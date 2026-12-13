/* eslint-disable typescript/no-explicit-any -- the machine is built from schemas whose variants are only
   known at run time; the exported types below are exact */
import { type Effect, Schema } from "effect"
import {
  Event,
  Machine,
  type MachineEventSchema,
  type MachineType,
  State,
} from "effect-machine"

/**
 * The short form of the machine most components need: one value, the events
 * that change it, and optionally the work that uses it. It returns an
 * ordinary effect-machine machine for `useMachine`, so `select`, `project`,
 * `simulate` and the event log treat it like a hand-written one. When a
 * component has states that carry different data (a dialog, a wizard, a
 * connection that retries), write the statechart with `Machine.make`.
 */

/** Event names a value machine with `run` uses itself. */
type Reserved = "Run" | "Succeeded" | "Failed" | "Reset"

/** The events the caller declares: field definitions by name, none of them reserved. */
export type ValueEvents = Record<string, Schema.Struct.Fields> & {
  readonly [K in Reserved]?: never
}

/** The state of a value machine without `run`: it is always `Idle`. */
export interface ValueIdle<V> {
  readonly _tag: "Idle"
  readonly value: V
}

/**
 * The states of a value machine with `run`. Every state holds the value;
 * `Done` adds what the work returned, `Failed` what it failed with.
 */
export type ValueState<V, A, E> =
  | ValueIdle<V>
  | { readonly _tag: "Running"; readonly value: V }
  | { readonly _tag: "Done"; readonly value: V; readonly result: A }
  | { readonly _tag: "Failed"; readonly value: V; readonly error: E }

/** The events `run`, `reset` and the work's outcome. */
export type WorkEvent<A, E> =
  | { readonly _tag: "Run" }
  | { readonly _tag: "Succeeded"; readonly result: A }
  | { readonly _tag: "Failed"; readonly error: E }
  | { readonly _tag: "Reset" }

/** What a value machine adds to the machine: the constructors of its events. */
export interface ValueMachine<
  V,
  D extends ValueEvents,
  I,
  S,
  W = never,
  R = never,
> extends MachineType<
  S,
  MachineEventSchema<D>["Type"] | W,
  R,
  any,
  any,
  I,
  any
> {
  /** The constructors of the declared events: `machine.events.Typed({ name })`. */
  readonly events: MachineEventSchema<D>
}

/** A value machine with `run`. */
export interface WorkingValueMachine<
  V,
  D extends ValueEvents,
  I,
  A,
  E,
  R,
> extends ValueMachine<V, D, I, ValueState<V, A, E>, WorkEvent<A, E>, R> {
  /** Starts the work on the current value; ignored while it runs. */
  readonly run: WorkEvent<A, E>
  /** Goes back to `Idle` from `Done` or `Failed`, keeping the value. */
  readonly reset: WorkEvent<A, E>
}

interface Common<V, D extends ValueEvents, I> {
  /** The value's Schema: it makes the state dehydratable for server rendering. */
  readonly value: Schema.Codec<V, unknown>
  /** The value before any event, or a function of the `useMachine` input. */
  readonly initial: V | ((input: I) => V)
  /** The events that change the value; `update` applies them and is pure. */
  readonly events?: D
  readonly update?: (value: V, event: MachineEventSchema<D>["Type"]) => V
}

/**
 * A value and the events that change it, Elm's `update`: a flag, a counter,
 * the text of a field.
 *
 * ```ts
 * const open = valueMachine({
 *   value: Schema.Boolean,
 *   initial: false,
 *   events: { Toggle: {} },
 *   update: (value) => !value,
 * })
 * handle.send(open.events.Toggle); handle.select((s) => s.value)
 * ```
 *
 * With `run`, it also holds the work that uses the value, such as submitting
 * a form: `Idle` → `run` → `Running` (the work runs on the value) → `Done` or
 * `Failed`, then `run` again, an edit, or `reset` back to `Idle`. While
 * `Running`, edits and `run` are ignored: the field is locked and a double
 * click submits once. Removing the component interrupts the work. `success`
 * and `failure` are the Schemas of what it returns and fails with (`Unknown`
 * when left out).
 *
 * ```ts
 * const login = valueMachine({
 *   value: Schema.String,
 *   initial: "",
 *   events: { Typed: { name: Schema.String } },
 *   update: (_, event) => event.name,
 *   run: (name) => session.signIn(name),
 * })
 * handle.send(login.events.Typed({ name })); handle.send(login.run)
 * ```
 */
export function valueMachine<
  V,
  A,
  E,
  R,
  const D extends ValueEvents = {},
  I = void,
>(
  options: Common<V, D, I> & {
    readonly run: (value: V) => Effect.Effect<A, E, R>
    readonly success?: Schema.Codec<A, unknown>
    readonly failure?: Schema.Codec<E, unknown>
  },
): WorkingValueMachine<V, D, I, A, E, R>
export function valueMachine<V, const D extends ValueEvents = {}, I = void>(
  options: Common<V, D, I>,
): ValueMachine<V, D, I, ValueIdle<V>>
export function valueMachine(options: {
  readonly value: Schema.Top
  readonly initial: unknown
  readonly events?: ValueEvents
  readonly update?: (value: unknown, event: any) => unknown
  readonly run?: (value: unknown) => Effect.Effect<unknown, unknown, unknown>
  readonly success?: Schema.Top
  readonly failure?: Schema.Top
}): unknown {
  const value = options.value
  const declared = options.events ?? {}
  const work = options.run
  const S = State(
    work === undefined
      ? { Idle: { value } }
      : {
          Idle: { value },
          Running: { value },
          Done: { value, result: options.success ?? Schema.Unknown },
          Failed: { value, error: options.failure ?? Schema.Unknown },
        },
  ) as any
  const Ev = Event(
    work === undefined
      ? declared
      : {
          ...declared,
          Run: {},
          Succeeded: { result: options.success ?? Schema.Unknown },
          Failed: { error: options.failure ?? Schema.Unknown },
          Reset: {},
        },
  ) as any
  const initial = options.initial
  const update = options.update ?? ((current: unknown) => current)
  let machine: any = Machine.make({
    state: S,
    event: Ev,
    initial:
      typeof initial === "function"
        ? (input: unknown) =>
            S.Idle({ value: (initial as (i: unknown) => unknown)(input) })
        : S.Idle({ value: initial }),
  } as any)
  // An edit is taken in every state but Running; after Done or Failed it goes back to Idle.
  const editable = work === undefined ? [S.Idle] : [S.Idle, S.Done, S.Failed]
  for (const tag of Object.keys(declared))
    machine = machine.on(editable, Ev[tag], ({ state, event }: any) =>
      S.Idle({ value: update(state.value, event) }),
    )
  if (work === undefined) return Object.assign(machine, { events: Ev })
  machine = machine
    .on([S.Idle, S.Done, S.Failed], Ev.Run, ({ state }: any) =>
      S.Running({ value: state.value }),
    )
    .task(S.Running, ({ state }: any) => work(state.value), {
      onSuccess: (result: unknown) => Ev.Succeeded({ result }),
      onFailure: (error: unknown) => Ev.Failed({ error }),
    })
    .on(S.Running, Ev.Succeeded, ({ state, event }: any) =>
      S.Done({ value: state.value, result: event.result }),
    )
    .on(S.Running, Ev.Failed, ({ state, event }: any) =>
      S.Failed({ value: state.value, error: event.error }),
    )
    .on([S.Done, S.Failed], Ev.Reset, ({ state }: any) =>
      S.Idle({ value: state.value }),
    )
  return Object.assign(machine, { events: Ev, run: Ev.Run, reset: Ev.Reset })
}
