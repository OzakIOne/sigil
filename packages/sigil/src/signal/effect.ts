import { Cause, Effect, Exit, FiberHandle, Option, Scope, Stream } from "effect"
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
        run(load(current)).addObserver((exit) => {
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
 * An Effect-returning function bound to the UI. Calling `run` again while
 * one is in flight interrupts the older one (latest wins), and removing the
 * component interrupts whatever is still running.
 */
export const action = <Args extends ReadonlyArray<unknown>, A, E, R>(
  fn: (...args: Args) => Effect.Effect<A, E, R>,
): Effect.Effect<Action<Args, A, E>, never, R | Scope.Scope> =>
  Effect.gen(function* () {
    const run = yield* FiberHandle.makeRuntime<R, E, A>()
    const result = signal<ActionState<A, E>>(AsyncResult.initial())
    return {
      result,
      pending: () => result().waiting,
      run: (...args: Args) => {
        const previous = result.peek()
        result.set(AsyncResult.waitingFrom(Option.some(previous)))
        run(fn(...args)).addObserver((exit) => {
          if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
            return
          result.set(
            AsyncResult.fromExitWithPrevious(exit, Option.some(previous)),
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
