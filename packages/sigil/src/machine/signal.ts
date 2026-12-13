import { Context, Effect, Equal, Option, type Scope } from "effect"
import {
  combineInspectors,
  Machine as EffectMachine,
  InspectorService,
  type MachineType,
} from "effect-machine"
import { HostEffects, inertEffects } from "../render/platform.ts"
import { track } from "../replay/replay.ts"
import { type ToolsOptions, WebMcp } from "../webmcp/service.ts"
import { type Accessor, computed, signal } from "../signal/core.ts"
import { defaultKey, type KeyOf, project, type Projected } from "./project.ts"
import { type ValueMachine, valueInfo } from "./constructors.ts"
import {
  Elements,
  type Handle,
  makeElements,
  makeSenders,
  type Tagged,
} from "./machine.ts"

/** Any effect-machine machine with states `S`, events `E`, services `R` and input `I`. */
/* eslint-disable typescript/no-explicit-any -- the schema-definition and output slots are invariant (Schema
   brands); effect-machine's own `AnyMachine` uses `any` for them too */
type AnyMachine<S extends Tagged, E extends Tagged, R, I> = MachineType<
  S,
  E,
  R,
  any,
  any,
  I,
  any
>
/* eslint-enable typescript/no-explicit-any */

/**
 * sigil's handle: the renderer-neutral `Handle`, plus fine-grained readers of
 * the actor's state. The actor is the only writer; these only read.
 */
export interface MachineHandle<
  S extends Tagged,
  E extends Tagged,
> extends Handle<S, E> {
  /**
   * `f` of the state, as an accessor that notifies only when its value
   * changes (`Equal.equals` by default: structurally equal data is equal).
   * For a few values: a count, a flag, a title.
   */
  readonly select: <A>(
    f: (state: S) => A,
    equals?: (a: A, b: A) => boolean,
  ) => Accessor<A>
  /**
   * `f` of the state (the whole state by default) as a projection: a
   * read-only tree whose every property read subscribes to that property
   * alone, arrays matched by `key` (an item's `id`, else its index). For
   * large state: a transition that changes one row writes one row.
   */
  readonly project: <A = S>(
    f?: (state: S) => A,
    options?: { readonly key?: KeyOf },
  ) => Accessor<Projected<A>>
}

/** The handle of a value machine: the machine's handle, and its value. */
export interface ValueHandle<
  S extends Tagged,
  E extends Tagged,
  V,
> extends MachineHandle<S, E> {
  /** The value, notified only when it changes. */
  readonly value: Accessor<V>
}

/** The handle of a value machine with `task`: its value, and its task. */
export interface WorkingValueHandle<
  S extends Tagged,
  E extends Tagged,
  V,
  In,
  A,
  Err,
> extends ValueHandle<S, E, V> {
  /** Whether the task runs (the state is `Running`). */
  readonly running: Accessor<boolean>
  /** What the last run returned, while `Done`. */
  readonly result: Accessor<A | undefined>
  /** What the last run failed with, while `Failed`. */
  readonly error: Accessor<Err | undefined>
  /** Starts the task on the current value and `input`; ignored while it runs. */
  readonly run: [In] extends [void] ? () => void : (input: In) => void
  /** Goes back to `Idle` after `Done` or `Failed`, keeping the value. */
  readonly reset: () => void
}

/** The handle `useMachine` returns for a value machine. */
export type ValueHandleOf<S extends Tagged, E extends Tagged, V, W> = [
  W,
] extends [never]
  ? ValueHandle<S, E, V>
  : W extends {
        readonly input: infer In
        readonly result: infer A
        readonly error: infer Err
      }
    ? WorkingValueHandle<S, E, V, In, A, Err>
    : never

export interface UseMachineOptions<I, P = never, Tag extends string = string> {
  /** The machine's input, when its `initial` takes one. */
  readonly input?: I
  /** Services the actor needs beyond the owner's, such as a component's options. */
  readonly provide?: Context.Context<P>
  /** Base for element ids; defaults to a unique `<name>-<n>`. */
  readonly id?: string
  /** Name used in element ids, inspection and WebMCP tool names. */
  readonly name?: string
  /**
   * How its WebMCP tools are described to agents, or `false` for none. With
   * `WebMcp.layer` provided, every mounted machine's events are tools.
   */
  readonly tools?: ToolsOptions<Exclude<Tag, `$${string}`>> | false
}

/**
 * Spawns an `effect-machine` actor for the current component, the analogue of
 * zag's `useMachine`; yield it in a component body. The actor runs with the
 * component's services, its own `Elements`, the renderer's `HostEffects`
 * and `options.provide`, so the
 * machine's other services become the component's. Its state is mirrored
 * into a signal. It belongs to the component's Scope: removing the
 * component stops it, and closing the render's Scope waits until the current
 * state's work has been interrupted. Sending from an event handler is
 * processed before `send` returns.
 */
export function useMachine<
  S extends Tagged,
  E extends Tagged,
  R,
  V,
  W,
  I = void,
  P = never,
>(
  machine: ValueMachine<S, E, I, R, V, W>,
  options?: UseMachineOptions<I, P, E["_tag"]>,
): Effect.Effect<
  ValueHandleOf<S, E, V, W>,
  never,
  Exclude<R, Elements | HostEffects | P> | Scope.Scope
>
export function useMachine<
  S extends Tagged,
  E extends Tagged,
  R,
  I = void,
  P = never,
>(
  machine: AnyMachine<S, E, R, I>,
  options?: UseMachineOptions<I, P, E["_tag"]>,
): Effect.Effect<
  MachineHandle<S, E>,
  never,
  Exclude<R, Elements | HostEffects | P> | Scope.Scope
>
export function useMachine<
  S extends Tagged,
  E extends Tagged,
  R,
  I = void,
  P = never,
>(
  machine: AnyMachine<S, E, R, I>,
  options: UseMachineOptions<I, P, E["_tag"]> = {},
): Effect.Effect<
  MachineHandle<S, E>,
  never,
  Exclude<R, Elements | HostEffects | P> | Scope.Scope
> {
  return Effect.gen(function* () {
    const elements = makeElements(options.name ?? "machine", options.id)
    // The renderer's platform work; none without one (a test that runs the machine alone).
    const host = Option.getOrElse(
      yield* Effect.serviceOption(HostEffects),
      () => inertEffects,
    )
    const name = options.name ?? "machine"
    // Records the actor in the event log and lets the replay show its past states.
    const tracked = yield* track(machine, name)
    const ambient = yield* Effect.serviceOption(InspectorService)
    const inspector =
      tracked.inspector === undefined || ambient._tag === "None"
        ? tracked.inspector
        : combineInspectors(ambient.value, tracked.inspector)
    const actor = yield* EffectMachine.scoped(
      EffectMachine.spawn(
        machine as AnyMachine<S, E, R, void>,
        { input: options.input, ...tracked.hydrate } as never,
      ),
    ).pipe(
      Effect.provideService(Elements, elements),
      Effect.provideService(HostEffects, host),
      inspector === undefined
        ? (self) => self
        : Effect.provideService(InspectorService, inspector),
      Effect.provide(
        (options.provide ?? Context.empty()) as Context.Context<P>,
      ),
    )
    yield* actor.start
    const state = signal(actor.client.getSnapshot())
    const projections = new Set<(next: S) => void>()
    const show = (next: S) => {
      state.set(next)
      for (const reconcile of projections) reconcile(next)
    }
    const { travelling, shown } = yield* tracked.attach({
      snapshot: actor.client.getSnapshot,
      show: show as (state: unknown) => void,
    })
    // Before any view reads it: while travelling, the handle starts at the recorded state.
    state.set(shown as S)
    // While travelling, the handle shows the past: the actor's changes wait, sends are ignored.
    const unsubscribe = actor.client.subscribe((next) => {
      if (!travelling()) show(next)
    })
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    const raw = (event: E) => {
      if (!travelling()) actor.client.send(event)
    }
    const send = makeSenders<E>(machine.eventSchema, raw)
    // WebMCP tools send through the same gate: a tool call while travelling is ignored like a click.
    const client = Object.assign(
      Object.create(actor.client) as typeof actor.client,
      {
        send: raw,
      },
    )
    yield* (yield* WebMcp).machine(
      machine,
      Object.assign(Object.create(actor) as typeof actor, { client }) as never,
      name,
      options.tools,
    )
    const select = <A>(
      f: (state: S) => A,
      equals: (a: A, b: A) => boolean = Equal.equals,
    ) => computed(() => f(state()), { equals })
    const handle = {
      state: () => state(),
      select: <A>(
        f: (state: S) => A,
        equals: (a: A, b: A) => boolean = Equal.equals,
      ) => computed(() => f(state()), { equals }),
      project: <A = S>(
        f: (state: S) => A = (s) => s as unknown as A,
        options: { readonly key?: KeyOf } = {},
      ) => {
        const projection = project(f(state.peek()), options.key ?? defaultKey)
        projections.add((next) => projection.show(f(next)))
        return projection.value
      },
      send,
      matches: (...tags: ReadonlyArray<S["_tag"]>) =>
        tags.includes(state()._tag as S["_tag"]),
      actor,
      elements,
    } satisfies MachineHandle<S, E>
    const value = valueInfo(machine)
    if (value === undefined) return handle
    type Valued = S & {
      readonly value: unknown
      readonly result?: unknown
      readonly error?: unknown
    }
    return Object.assign(handle, {
      value: select((s) => (s as Valued).value),
      ...(value.working
        ? {
            running: select((s) => s._tag === "Running"),
            result: select((s) => (s as Valued).result),
            error: select((s) => (s as Valued).error),
            run: (input?: unknown) => raw({ _tag: "$run", input } as never),
            reset: () => raw({ _tag: "$reset" } as never),
          }
        : {}),
    })
  }) as Effect.Effect<
    MachineHandle<S, E>,
    never,
    Exclude<R, Elements | HostEffects | P> | Scope.Scope
  >
}
