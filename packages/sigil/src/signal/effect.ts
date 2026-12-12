import {
  Cause,
  Effect,
  Exit,
  Fiber,
  FiberHandle,
  Option,
  Scope,
  Semaphore,
  Stream,
} from "effect"
import { SIGIL_DUPLICATE_LOAD } from "../diagnostics/codes.ts"
import { diagnose } from "../diagnostics/index.ts"
import { EventLog, note, timed } from "../log/log.ts"
import { AsyncResult } from "effect/reactivity"
import {
  type Accessor,
  computed,
  getOwner,
  runWithOwner,
  signal,
  untrack,
  watch,
} from "./core.ts"

/**
 * Effects that bind async work to the UI. Each is yielded in a component
 * body, so its services become the component's: a missing one is a type
 * error at `render`. Each fiber belongs to the component's Scope: removing
 * the component interrupts it, and closing the render's Scope waits for it.
 * To read a service, `yield*` it; to run a fiber for the component's
 * lifetime, `Effect.forkScoped`.
 */

/** Runs of each lookup in flight, by key: a second one is a duplicate. */
const inflight = new WeakMap<Function, Map<string, number>>()

const track = (load: Function, key: unknown) => {
  let runs = inflight.get(load)
  if (runs === undefined) inflight.set(load, (runs = new Map()))
  const id = keyOf(key)
  const count = (runs.get(id) ?? 0) + 1
  runs.set(id, count)
  return {
    key: id,
    duplicate: count > 1,
    release: () => {
      const left = runs.get(id)! - 1
      if (left === 0) runs.delete(id)
      else runs.set(id, left)
    },
  }
}

const keyOf = (key: unknown): string => {
  try {
    return JSON.stringify(key) ?? String(key)
  } catch {
    return String(key)
  }
}

/**
 * Runs `load(key())` whenever `key` changes and exposes the latest result.
 * A new key interrupts the previous fiber, and the previous value stays
 * visible as `waiting` until the new one settles (stale-while-revalidate).
 */
export const resource = <K, A, E, R>(
  key: Accessor<K>,
  load: (key: K) => Effect.Effect<A, E, R>,
): Effect.Effect<
  Accessor<AsyncResult.AsyncResult<A, E>>,
  never,
  R | Scope.Scope
> =>
  Effect.gen(function* () {
    const run = yield* FiberHandle.makeRuntime<R, E, A>()
    const result = signal<AsyncResult.AsyncResult<A, E>>(
      AsyncResult.initial(true),
    )
    watch(() => {
      const current = key()
      untrack(() => {
        const previous = result.peek()
        result.set(AsyncResult.waitingFrom(Option.some(previous)))
        const done = track(load, current)
        run(
          done.duplicate
            ? Effect.andThen(
                diagnose(SIGIL_DUPLICATE_LOAD, {
                  where: `resource ${load.name || "(anonymous)"}(${done.key})`,
                }),
                load(current),
              )
            : load(current),
        ).addObserver((exit) => {
          done.release()
          if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
            return
          result.set(
            AsyncResult.fromExitWithPrevious(exit, Option.some(previous)),
          )
        })
      })
    })
    return result as Accessor<AsyncResult.AsyncResult<A, E>>
  })

/** Follows a Stream for the component's lifetime: the latest element, or `initial` before the first one. */
export const fromStream = <A, E, R>(
  stream: Stream.Stream<A, E, R>,
  initial: A,
): Effect.Effect<Accessor<A>, never, R | Scope.Scope> =>
  Effect.gen(function* () {
    const value = signal(initial)
    yield* Effect.forkScoped(
      Stream.runForEach(stream, (a) => Effect.sync(() => value.set(a))),
    )
    return value as Accessor<A>
  })

export type ActionState<A, E> = AsyncResult.AsyncResult<A, E>

export interface Action<Args extends ReadonlyArray<unknown>, A, E> {
  readonly run: (...args: Args) => void
  readonly result: Accessor<ActionState<A, E>>
  readonly pending: Accessor<boolean>
}

/**
 * What a call to `run` does while an earlier one is still running:
 * - `"queue"` (default): it waits its turn, so every call runs to its end in
 *   order; a write the server may already have committed is never cut off;
 * - `"switch"`: it interrupts the earlier one (latest wins), for reads such
 *   as a search as you type;
 * - `"concurrent"`: both run.
 */
export type ActionMode = "queue" | "switch" | "concurrent"

/**
 * An Effect-returning function bound to the UI. `mode` says what a call does
 * while an earlier one runs; `pending` is true until every call has ended,
 * `result` is the outcome of the last one to end. Removing the component
 * interrupts whatever is still running or waiting.
 */
export const action = <Args extends ReadonlyArray<unknown>, A, E, R>(
  fn: (...args: Args) => Effect.Effect<A, E, R>,
  options: { readonly mode?: ActionMode } = {},
): Effect.Effect<Action<Args, A, E>, never, R | Scope.Scope> =>
  Effect.gen(function* () {
    const mode = options.mode ?? "queue"
    const name = fn.name || "(anonymous)"
    /** With an event log, each run records its start and its end. */
    const logged = (yield* EventLog).enabled
      ? (effect: Effect.Effect<A, E, R>) =>
          Effect.andThen(
            note("action", name, { phase: "start", mode }),
            timed(effect, "action", name, { phase: "end", mode }),
          )
      : (effect: Effect.Effect<A, E, R>) => effect
    const runSwitch = yield* FiberHandle.makeRuntime<R, E, A>()
    const runFork = Effect.runForkWith(yield* Effect.context<R | Scope.Scope>())
    const scope = yield* Scope.Scope
    const turn = yield* Semaphore.make(1)
    const result = signal<ActionState<A, E>>(AsyncResult.initial())
    const running = signal(0)
    const start = (effect: Effect.Effect<A, E, R>) =>
      mode === "switch"
        ? runSwitch(effect)
        : Fiber.runIn(
            runFork(mode === "queue" ? turn.withPermits(1)(effect) : effect),
            scope,
          )
    return {
      result,
      pending: () => running() > 0,
      run: (...args: Args) => {
        running.update((n) => n + 1)
        const previous = result.peek()
        result.set(AsyncResult.waitingFrom(Option.some(previous)))
        start(logged(fn(...args))).addObserver((exit) => {
          running.update((n) => n - 1)
          if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) {
            if (running.peek() === 0) result.set(previous)
            return
          }
          const settled = AsyncResult.fromExitWithPrevious(
            exit,
            Option.some(previous),
          )
          result.set(
            running.peek() > 0
              ? AsyncResult.waitingFrom(Option.some(settled))
              : settled,
          )
        })
      },
    }
  })

export interface Optimistic<A> {
  /** The source with every update in flight applied, oldest first. */
  readonly value: Accessor<A>
  /**
   * Shows `update` applied to the source for as long as the current Scope is
   * open: wrap the write in `Effect.scoped`. When the write fails (or is
   * interrupted) the update is dropped at once; when it succeeds the update
   * stays until the source changes, so the page never flashes the old value
   * between the write and the reload that brings the new one.
   */
  readonly apply: (
    update: (value: A) => A,
  ) => Effect.Effect<void, never, Scope.Scope>
}

/**
 * Optimistic updates over `source` (a loader's data, a query's value): call it
 * in a component body, read `value` in the markup, and `apply` an update
 * inside the action that writes.
 */
export const optimistic = <A>(source: Accessor<A>): Optimistic<A> => {
  const owner = getOwner()
  const updates = signal<ReadonlyArray<(value: A) => A>>([])
  const drop = (update: (value: A) => A) =>
    updates.update((list) => list.filter((u) => u !== update))
  /** Drops `update` the next time the source changes. */
  const dropOnChange = (update: (value: A) => A) => {
    const seen = untrack(source)
    runWithOwner(owner, () => {
      const stop = watch(() => {
        if (source() === seen) return
        drop(update)
        queueMicrotask(() => stop())
      })
    })
  }
  return {
    value: computed(() => updates().reduce((value, f) => f(value), source())),
    apply: (update) => {
      const own = (value: A) => update(value)
      return Effect.andThen(
        Effect.sync(() => updates.update((list) => [...list, own])),
        Effect.addFinalizer((exit) =>
          Effect.sync(() =>
            Exit.isSuccess(exit) ? dropOnChange(own) : drop(own),
          ),
        ),
      )
    },
  }
}
