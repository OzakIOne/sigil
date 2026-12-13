/* eslint-disable typescript/no-explicit-any -- the machine is built from schemas whose variants are only
   known at run time; the exported types below are exact */
import { type Effect, Schema } from "effect"
import { Event, Machine, type MachineType, State } from "effect-machine"

/**
 * The short form of the machine most components need: one value, the events
 * that change it, and optionally the work that uses it. It returns an
 * ordinary effect-machine machine for `useMachine`, so `select`, `project`,
 * `simulate` and the event log treat it like a hand-written one. When a
 * component has states that carry different data (a dialog, a wizard, a
 * connection that retries), write the statechart with `Machine.make`.
 */

export const PayloadTypeId = "~sigil/machine/Payload" as const

/** An event with fields, and how it changes the value. */
export interface Payload<V, F extends Schema.Struct.Fields> {
  readonly [PayloadTypeId]: true
  readonly fields: F
  readonly update: (value: V, fields: Schema.Struct.Type<F>) => V
}

/**
 * What `on` receives: declares an event that carries fields, such as
 * `Typed: fields({ name: Schema.String }, (value, { name }) => name)`, sent
 * as `handle.send.Typed({ name })`.
 */
export type DeclareFields<V> = <F extends Schema.Struct.Fields>(
  fields: F,
  update: (value: V, fields: Schema.Struct.Type<F>) => V,
) => Payload<V, F>

const fieldsOf =
  <V>(): DeclareFields<V> =>
  (fields, update) => ({
    [PayloadTypeId]: true,
    fields,
    update,
  })

/** How one event without fields changes the value. */
export type On<V> = (value: V) => V

/** The events of a value machine, by name. */
export type ValueOn<V> = Record<string, On<V> | Payload<V, any>>

/** The events `on` declares, as tagged values. */
export type OnEvent<O> = string extends keyof O
  ? never // without `on`, no event
  : {
      [K in keyof O & string]: O[K] extends Payload<any, infer F>
        ? { readonly _tag: K } & Schema.Struct.Type<F>
        : { readonly _tag: K }
    }[keyof O & string]

/** The state of a value machine without `run`: it is always `Idle`. */
export interface ValueIdle<V> {
  readonly _tag: "Idle"
  readonly value: V
}

/**
 * The states of a value machine with `run`. Every state holds the value;
 * `Running` adds the argument `run` was given, `Done` what the work
 * returned, `Failed` what it failed with.
 */
export type ValueState<V, Arg, A, E> =
  | ValueIdle<V>
  | { readonly _tag: "Running"; readonly value: V; readonly arg: Arg }
  | { readonly _tag: "Done"; readonly value: V; readonly result: A }
  | { readonly _tag: "Failed"; readonly value: V; readonly error: E }

/** The machine's own events: the handle sends them through `run` and `reset`. */
export type WorkEvent<Arg, A, E> =
  | { readonly _tag: "$run"; readonly arg: Arg }
  | { readonly _tag: "$succeeded"; readonly result: A }
  | { readonly _tag: "$failed"; readonly error: E }
  | { readonly _tag: "$reset" }

export const ValueTypeId = "~sigil/machine/Value" as const

/** What the handle of a value machine adds: read by `useMachine`. */
export interface ValueInfo<V, Work> {
  readonly value: V
  /** `never` without `run`; else what `run` takes, returns and fails with. */
  readonly work: Work
}

/** A value machine: an effect-machine machine whose handle also reads its value. */
export interface ValueMachine<S, Ev, I, R, V, Work> extends MachineType<
  S,
  Ev,
  R,
  any,
  any,
  I,
  any
> {
  readonly [ValueTypeId]: ValueInfo<V, Work>
}

interface Common<V, O, I> {
  /** The value's Schema: it makes the state dehydratable for server rendering. */
  readonly value: Schema.Codec<V, unknown>
  /** The value before any event, or a function of the `useMachine` input. */
  readonly initial: V | ((input: I) => V)
  /**
   * The events that change the value, each with how it does (pure): an event
   * without fields is a function of the value, one with fields is
   * `fields(schema, (value, fields) => next)`.
   */
  readonly on?: (fields: DeclareFields<V>) => O
}

/**
 * A value and the events that change it: a flag, a counter, the text of a
 * field.
 *
 * ```ts
 * const open = valueMachine({
 *   value: Schema.Boolean,
 *   initial: false,
 *   on: () => ({ Toggle: (open) => !open }),
 * })
 * const flag = yield* useMachine(open)
 * flag.send.Toggle(); flag.value()
 * ```
 *
 * With `run`, it also holds the work that uses the value, such as submitting
 * a form: `handle.run(arg)` goes from `Idle` to `Running`, the work runs on
 * the value and `arg` (whose Schema is `arg`; none by default), then `Done`
 * or `Failed`. While `Running`, events and `run` are ignored: the field is
 * locked and a double click submits once. After `Done` or `Failed`, an event
 * goes back to `Idle`, and so does `handle.reset()`. Removing the component
 * interrupts the work. `success` and `failure` are the Schemas of what it
 * returns and fails with (`Unknown` when left out).
 *
 * ```ts
 * const login = valueMachine({
 *   value: Schema.String,
 *   initial: "",
 *   on: (fields) => ({
 *     Typed: fields({ name: Schema.String }, (_, { name }) => name),
 *   }),
 *   arg: Schema.String,
 *   run: (name, redirect) => signIn(name, redirect),
 * })
 * form.send.Typed({ name }); form.run(redirect); form.running()
 * ```
 */
export function valueMachine<
  V,
  A,
  E,
  R,
  O extends ValueOn<V>,
  I = void,
  Arg = void,
>(
  options: Common<V, O, I> & {
    readonly arg?: Schema.Codec<Arg, unknown>
    readonly run: (value: V, arg: Arg) => Effect.Effect<A, E, R>
    readonly success?: Schema.Codec<A, unknown>
    readonly failure?: Schema.Codec<E, unknown>
  },
): ValueMachine<
  ValueState<V, Arg, A, E>,
  OnEvent<O> | WorkEvent<Arg, A, E>,
  I,
  R,
  V,
  { readonly arg: Arg; readonly result: A; readonly error: E }
>
export function valueMachine<V, O extends ValueOn<V>, I = void>(
  options: Common<V, O, I>,
): ValueMachine<ValueIdle<V>, OnEvent<O>, I, never, V, never>
export function valueMachine(options: {
  readonly value: Schema.Top
  readonly initial: unknown
  readonly on?: (
    fields: DeclareFields<unknown>,
  ) => Record<string, On<unknown> | Payload<unknown, any>>
  readonly arg?: Schema.Top
  readonly run?: (
    value: unknown,
    arg: unknown,
  ) => Effect.Effect<unknown, unknown, unknown>
  readonly success?: Schema.Top
  readonly failure?: Schema.Top
}): unknown {
  const value = options.value
  const on = options.on?.(fieldsOf()) ?? {}
  const work = options.run
  const result = options.success ?? Schema.Unknown
  const error = options.failure ?? Schema.Unknown
  const arg = options.arg ?? Schema.Void
  const S = State(
    work === undefined
      ? { Idle: { value } }
      : {
          Idle: { value },
          Running: { value, arg },
          Done: { value, result },
          Failed: { value, error },
        },
  ) as any
  const declared = Object.fromEntries(
    Object.entries(on).map(([name, handler]) => [
      name,
      PayloadTypeId in handler ? handler.fields : {},
    ]),
  )
  const Ev = Event(
    work === undefined
      ? declared
      : {
          ...declared,
          $run: { arg },
          $succeeded: { result },
          $failed: { error },
          $reset: {},
        },
  ) as any
  const initial = options.initial
  let machine: any = Machine.make({
    state: S,
    event: Ev,
    initial:
      typeof initial === "function"
        ? (input: unknown) =>
            S.Idle({ value: (initial as (i: unknown) => unknown)(input) })
        : S.Idle({ value: initial }),
  } as any)
  // An event is taken in every state but Running; after Done or Failed it goes back to Idle.
  const editable = work === undefined ? [S.Idle] : [S.Idle, S.Done, S.Failed]
  for (const [name, handler] of Object.entries(on))
    machine = machine.on(editable, Ev[name], ({ state, event }: any) =>
      S.Idle({
        value:
          PayloadTypeId in handler
            ? handler.update(state.value, event)
            : handler(state.value),
      }),
    )
  if (work !== undefined)
    machine = machine
      .on([S.Idle, S.Done, S.Failed], Ev.$run, ({ state, event }: any) =>
        S.Running({ value: state.value, arg: event.arg }),
      )
      .task(S.Running, ({ state }: any) => work(state.value, state.arg), {
        onSuccess: (done: unknown) => Ev.$succeeded({ result: done }),
        onFailure: (failed: unknown) => Ev.$failed({ error: failed }),
      })
      .on(S.Running, Ev.$succeeded, ({ state, event }: any) =>
        S.Done({ value: state.value, result: event.result }),
      )
      .on(S.Running, Ev.$failed, ({ state, event }: any) =>
        S.Failed({ value: state.value, error: event.error }),
      )
      .on([S.Done, S.Failed], Ev.$reset, ({ state }: any) =>
        S.Idle({ value: state.value }),
      )
  return Object.assign(machine, {
    [ValueTypeId]: { working: work !== undefined },
  })
}

/** Whether a machine was made by `valueMachine`, and whether it has `run`. */
export const valueInfo = (
  machine: object,
): { readonly working: boolean } | undefined =>
  ValueTypeId in machine
    ? (machine as unknown as Record<typeof ValueTypeId, { working: boolean }>)[
        ValueTypeId
      ]
    : undefined
