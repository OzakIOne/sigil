import { Context, Effect, Equal, Option, type Scope } from "effect"
import {
  combineInspectors,
  InspectorService,
  type MachineType,
} from "effect-machine"
import { HostEffects, inertEffects } from "../render/platform.ts"
import { track } from "../replay/replay.ts"
import {
  type MachineClient,
  type ToolsOptions,
  WebMcp,
} from "../webmcp/service.ts"
import {
  type Accessor,
  computed,
  type Owner,
  ownerNow,
  runWithOwner,
  type Signal,
  signal,
  untrack,
} from "../signal/core.ts"
import { type Actor, type Definition, start } from "./actor.ts"
import {
  type ComputedAccessors,
  type ComputedOf,
  computedOf,
  type HasComputed,
  original,
} from "./computed.ts"
import { defaultKey, type KeyOf, project, type Projected } from "./project.ts"
import { type ValueMachine, valueInfo } from "./constructors.ts"
import {
  Elements,
  type Handle,
  makeElements,
  makeSenders,
  reserveElements,
  type Senders,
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

/** The states, events, services and input of a machine `M`. */
type Parts<M> =
  M extends MachineType<infer S, infer E, infer R, any, any, infer I, any>
    ? {
        readonly state: S & Tagged
        readonly event: E & Tagged
        readonly services: R
        readonly input: I
      }
    : never
/* eslint-enable typescript/no-explicit-any */

/**
 * sigil's handle: the renderer-neutral `Handle`, plus fine-grained readers of
 * the actor's state and of the machine's computed values `C`. The actor is
 * the only writer; these only read.
 */
export interface MachineHandle<
  S extends Tagged,
  E extends Tagged,
  C = {},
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
  /**
   * The machine's computed values (`valueMachine({ computed })`,
   * `withComputed`), one accessor each, notified only when it changes.
   */
  readonly computed: ComputedAccessors<C>
}

/** The handle of a value machine: the machine's handle, and its value. */
export interface ValueHandle<
  S extends Tagged,
  E extends Tagged,
  V,
  C = {},
> extends MachineHandle<S, E, C> {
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
  C = {},
> extends ValueHandle<S, E, V, C> {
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
export type ValueHandleOf<S extends Tagged, E extends Tagged, V, W, C = {}> = [
  W,
] extends [never]
  ? ValueHandle<S, E, V, C>
  : W extends {
        readonly input: infer In
        readonly result: infer A
        readonly error: infer Err
      }
    ? WorkingValueHandle<S, E, V, In, A, Err, C>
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

type Derive = (state: unknown) => unknown

/**
 * A handle's computed accessors, made on first read: the prototype for a
 * machine's computed values has a getter per name that makes the accessor
 * and keeps it on the instance.
 */
const computedPrototypes = new WeakMap<object, object>()
const noComputed = Object.freeze({})

const computedAccessors = (
  computed: Readonly<Record<string, Derive>> | undefined,
  handle: { readonly _own: (f: Derive) => Accessor<unknown> },
): object => {
  if (computed === undefined) return noComputed
  let prototype = computedPrototypes.get(computed)
  if (prototype === undefined) {
    prototype = {}
    for (const name of Object.keys(computed))
      Object.defineProperty(prototype, name, {
        get(this: { readonly handle: typeof handle }) {
          const accessor = this.handle._own(computed[name]!)
          Object.defineProperty(this, name, { value: accessor })
          return accessor
        },
      })
    computedPrototypes.set(computed, prototype)
  }
  return Object.assign(Object.create(prototype) as object, { handle })
}

/**
 * The handle's methods live on a prototype, and what it makes for a reader
 * (`elements`, `send`, `computed`, a value machine's accessors) is made on
 * first read: a live machine holds its state signal and little else.
 */
class LiveHandle<S extends Tagged, E extends Tagged> {
  /** @internal */ readonly _state: Signal<S>
  /** @internal */ readonly _send: (event: E) => void
  /** @internal */ readonly _machine: {
    readonly eventSchema: { readonly variants: object }
  }
  /** @internal */ readonly _elements: () => Elements["Service"]
  /** @internal */ _projections: Set<(next: S) => void> | undefined
  /** @internal The owner of the component that made the handle: accessors made on first read belong to it. */
  readonly _owner: Owner | undefined
  constructor(
    state: Signal<S>,
    send: (event: E) => void,
    machine: { readonly eventSchema: { readonly variants: object } },
    elements: () => Elements["Service"],
  ) {
    this._state = state
    this._send = send
    this._machine = machine
    this._elements = elements
    this._projections = undefined
    this._owner = ownerNow()
  }
  /** @internal `select`, owned by the handle's component rather than by whatever first read it. */
  _own<A>(f: (state: S) => A): Accessor<A> {
    return runWithOwner(this._owner, () => untrack(() => this.select(f)))
  }
  declare readonly state: () => S
  select<A>(
    f: (state: S) => A,
    equals: (a: A, b: A) => boolean = Equal.equals,
  ): Accessor<A> {
    const state = this._state
    return computed(() => f(state()), { equals })
  }
  project<A = S>(
    f: (state: S) => A = (s) => s as unknown as A,
    options: { readonly key?: KeyOf } = {},
  ): Accessor<Projected<A>> {
    const projection = project(f(this._state.peek()), options.key ?? defaultKey)
    ;(this._projections ??= new Set()).add((next) => projection.show(f(next)))
    return projection.value
  }
  matches(...tags: ReadonlyArray<S["_tag"]>): boolean {
    return tags.includes(this._state()._tag as S["_tag"])
  }
  get send(): Senders<E> {
    const send = makeSenders<E>(this._machine.eventSchema, this._send)
    Object.defineProperty(this, "send", { value: send })
    return send
  }
  get elements(): Elements["Service"] {
    const elements = this._elements()
    Object.defineProperty(this, "elements", { value: elements })
    return elements
  }
  get computed(): object {
    const accessors = computedAccessors(
      computedOf(this._machine),
      this as unknown as { readonly _own: (f: Derive) => Accessor<unknown> },
    )
    Object.defineProperty(this, "computed", { value: accessors })
    return accessors
  }
  /** @internal Shows `next` through the handle. */
  _show(next: S): void {
    this._state.set(next)
    if (this._projections !== undefined)
      for (const reconcile of this._projections) reconcile(next)
  }
}
// `state` is called detached (`const { state } = handle`): it reads through the handle it was taken from.
Object.defineProperty(LiveHandle.prototype, "state", {
  get(this: LiveHandle<Tagged, Tagged>) {
    const state = this._state
    const read = () => state()
    Object.defineProperty(this, "state", { value: read })
    return read
  },
})

type Valued = Tagged & {
  readonly value: unknown
  readonly result?: unknown
  readonly error?: unknown
}

const lazy = <A>(self: object, name: string, value: A): A => {
  Object.defineProperty(self, name, { value })
  return value
}

class LiveValueHandle extends LiveHandle<Valued, Tagged> {
  get value(): Accessor<unknown> {
    return lazy(
      this,
      "value",
      this._own((s) => s.value),
    )
  }
}

class LiveWorkingHandle extends LiveValueHandle {
  get running(): Accessor<boolean> {
    return lazy(
      this,
      "running",
      this._own((s) => s._tag === "Running"),
    )
  }
  get result(): Accessor<unknown> {
    return lazy(
      this,
      "result",
      this._own((s) => s.result),
    )
  }
  get error(): Accessor<unknown> {
    return lazy(
      this,
      "error",
      this._own((s) => s.error),
    )
  }
  get run(): (input?: unknown) => void {
    const send = this._send
    return lazy(this, "run", (input?: unknown) =>
      send({ _tag: "$run", input } as Tagged),
    )
  }
  get reset(): () => void {
    const send = this._send
    return lazy(this, "reset", () => send({ _tag: "$reset" }))
  }
}

/**
 * Starts an actor for `machine` in the current component, the analogue of
 * zag's `useMachine`; yield it in a component body. The actor runs with the
 * component's services, its own `Elements`, the renderer's `HostEffects`
 * and `options.provide`, so the
 * machine's other services become the component's. Its state is mirrored
 * into a signal. It belongs to the component's Scope: removing the
 * component stops it, and closing the render's Scope waits until the current
 * state's work has been interrupted. A send is processed before it returns.
 */
export function useMachine<
  S extends Tagged,
  E extends Tagged,
  R,
  V,
  W,
  C,
  I = void,
  P = never,
>(
  machine: ValueMachine<S, E, I, R, V, W, C>,
  options?: UseMachineOptions<I, P, E["_tag"]>,
): Effect.Effect<
  ValueHandleOf<S, E, V, W, C>,
  never,
  Exclude<R, Elements | HostEffects | P> | Scope.Scope
>
export function useMachine<
  M extends HasComputed<unknown> & {
    readonly eventSchema: { readonly variants: object }
  },
  P = never,
>(
  machine: M,
  options?: UseMachineOptions<Parts<M>["input"], P, Parts<M>["event"]["_tag"]>,
): Effect.Effect<
  MachineHandle<Parts<M>["state"], Parts<M>["event"], ComputedOf<M>>,
  never,
  Exclude<Parts<M>["services"], Elements | P> | Scope.Scope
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
    // The renderer's platform work; none without one (a test that runs the machine alone).
    const host = Option.getOrElse(
      yield* Effect.serviceOption(HostEffects),
      () => inertEffects,
    )
    const name = options.name ?? "machine"
    const base = reserveElements(name, options.id)
    let elements: Elements["Service"] | undefined
    const elementsOf = () => (elements ??= makeElements(name, base))
    // Records the actor in the event log and lets the replay show its past states.
    const tracked = yield* track(machine, name)
    const ambient = yield* Effect.serviceOption(InspectorService)
    const inspector =
      tracked.inspector === undefined || ambient._tag === "None"
        ? (tracked.inspector ?? Option.getOrUndefined(ambient))
        : combineInspectors(ambient.value, tracked.inspector)
    const owner = yield* Effect.context<never>()
    // While travelling, the handle shows the past: the actor's changes wait, sends are ignored.
    let travelling = (): boolean => false
    const actor: Actor<S, E> = yield* start<S, E>(
      original(machine) as unknown as Definition,
      {
        id: tracked.id,
        input: options.input,
        hydrate: tracked.hydrate as S | undefined,
        services: () =>
          Context.merge(
            Context.add(
              Context.add(owner, Elements, elementsOf()),
              HostEffects,
              host,
            ),
            (options.provide ?? Context.empty()) as Context.Context<never>,
          ),
        inspector,
        blocked: () => travelling(),
      },
    )
    const state = signal(actor.getSnapshot())
    const send = (event: E) => actor.send(event)
    const value = valueInfo(machine)
    const handle =
      value === undefined
        ? new LiveHandle<S, E>(state, send, machine, elementsOf)
        : new (value.working ? LiveWorkingHandle : LiveValueHandle)(
            state as never,
            send as never,
            machine,
            elementsOf,
          )
    const attached = yield* tracked.attach({
      snapshot: () => actor.getSnapshot(),
      show: (next: unknown) => handle._show(next as never),
    })
    travelling = attached.travelling
    // Before any view reads it: while travelling, the handle starts at the recorded state.
    state.set(attached.shown as S)
    // A stopped actor tells nothing, so this subscription ends with it.
    actor.subscribe((next) => {
      if (!travelling()) handle._show(next as never)
    })
    // WebMCP tools send through the same gate: a tool call while travelling is ignored like a click.
    yield* (yield* WebMcp).machine(
      machine,
      actor as unknown as MachineClient,
      name,
      options.tools,
    )
    return handle as unknown as MachineHandle<S, E>
  }) as Effect.Effect<
    MachineHandle<S, E>,
    never,
    Exclude<R, Elements | HostEffects | P> | Scope.Scope
  >
}
