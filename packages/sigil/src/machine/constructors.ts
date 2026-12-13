/* eslint-disable typescript/no-explicit-any -- the machine is built from schemas whose variants are only
   known at run time; the exported types below are exact */
import { type Effect, Schema } from "effect"
import { Event, Machine, type MachineType, State } from "effect-machine"
import {
  type ComputedDefs,
  ComputedTypeId,
  type HasComputed,
} from "./computed.ts"

/**
 * The short form of the machine most components need: one value, the events
 * that change it, and optionally one task that uses it. It returns an
 * ordinary effect-machine machine for `useMachine`, so `select`, `project`,
 * `simulate` and the event log treat it like a hand-written one. When a
 * component has states that carry different data (a dialog, a wizard, a
 * connection that retries), write the statechart with `Machine.make`.
 */

/** The fields of each event, by name: `{ Typed: { name: Schema.String }, Clear: {} }`. */
export type ValueEvents = Record<string, Schema.Struct.Fields>

/** The decoded fields of one event (no index signature for an event without fields). */
type FieldsType<F> = F extends Schema.Struct.Fields
  ? Schema.Struct.Type<F>
  : never

/** How each declared event changes the value: `(value, fields) => next`, pure. */
export type ValueHandlers<V, Ev> = {
  readonly [K in keyof Ev]: (value: V, fields: FieldsType<Ev[K]>) => V
}

/** The declared events, as tagged values. */
export type ValueEvent<Ev> = {
  [K in keyof Ev & string]: { readonly _tag: K } & FieldsType<Ev[K]>
}[keyof Ev & string]

/** What a task's `run` receives: the current value, and what `handle.run` was given. */
export interface TaskContext<V, In> {
  readonly value: V
  readonly input: In
}

/** The one piece of work a value machine runs on its value. */
export interface ValueTask<V, In, A, E, R> {
  /** The Schema of what `handle.run(input)` takes; none by default (`handle.run()`). */
  readonly input?: Schema.Codec<In, unknown>
  /** The Schema of what `run` returns (`handle.result()`); `Unknown` by default. */
  readonly success?: Schema.Codec<A, unknown>
  /** The Schema of what `run` fails with (`handle.error()`); `Unknown` by default. */
  readonly error?: Schema.Codec<E, unknown>
  /** The work, on the current value and the input; it runs while the state is `Running`. */
  readonly run: (context: TaskContext<V, In>) => Effect.Effect<A, E, R>
}

/** The state of a value machine without `task`: it is always `Idle`. */
export interface ValueIdle<V> {
  readonly _tag: "Idle"
  readonly value: V
}

/**
 * The states of a value machine with `task`. Every state holds the value;
 * `Running` adds the input `run` was given, `Done` what the task returned,
 * `Failed` what it failed with.
 */
export type ValueState<V, In, A, E> =
  | ValueIdle<V>
  | { readonly _tag: "Running"; readonly value: V; readonly input: In }
  | { readonly _tag: "Done"; readonly value: V; readonly result: A }
  | { readonly _tag: "Failed"; readonly value: V; readonly error: E }

/** The machine's own events: the handle sends them through `run` and `reset`. */
export type TaskEvent<In, A, E> =
  | { readonly _tag: "$run"; readonly input: In }
  | { readonly _tag: "$succeeded"; readonly result: A }
  | { readonly _tag: "$failed"; readonly error: E }
  | { readonly _tag: "$reset" }

export const ValueTypeId = "~sigil/machine/Value" as const

/** What `useMachine` reads to add `value` (and, with a task, `run`, …) to the handle. */
export interface ValueInfo<V, Work> {
  readonly value: V
  /** `never` without `task`; else what the task takes, returns and fails with. */
  readonly work: Work
}

/** A value machine: an effect-machine machine whose handle also reads its value, and its computed values `C`. */
export interface ValueMachine<S, Ev, I, R, V, Work, C = {}>
  extends MachineType<S, Ev, R, any, any, I, any>, HasComputed<C> {
  readonly [ValueTypeId]: ValueInfo<V, Work>
}

/**
 * The options every value machine has. `on` is required when `events`
 * declares any, and names exactly those events.
 */
export type ValueOptions<V, Ev, I, C = {}> = {
  /** The value's Schema: it makes the state dehydratable for server rendering. */
  readonly schema: Schema.Codec<V, unknown>
  /** The value before any event, or a function of the `useMachine` input. */
  readonly initial: V | ((input: I) => V)
  /** The events that change the value, each with its fields' Schemas. */
  readonly events?: Ev
  /** Values derived from the value, each a pure function of it: `handle.computed.<name>()`. */
  readonly computed?: ComputedDefs<NoInfer<V>, C>
} & ([keyof Ev] extends [never]
  ? { readonly on?: Record<string, never> }
  : {
      /** How each event changes the value (pure). */
      readonly on: ValueHandlers<V, NoInfer<Ev>>
    })

/**
 * A value and the events that change it: a flag, a counter, the text of a
 * field.
 *
 * ```ts
 * const open = valueMachine({
 *   schema: Schema.Boolean,
 *   initial: false,
 *   events: { Toggle: {} },
 *   on: { Toggle: (open) => !open },
 * })
 * const flag = yield* useMachine(open)
 * flag.send.Toggle(); flag.value()
 * ```
 *
 * With `task`, it also runs one piece of work on the value, such as signing
 * in with the name typed: `handle.run(input)` goes from `Idle` to `Running`,
 * `task.run({ value, input })` runs, then `Done` or `Failed`. While
 * `Running`, events and `run` are ignored: the field is locked and a double
 * click signs in once. After `Done` or `Failed`, an event goes back to
 * `Idle`, and so does `handle.reset()`. Removing the component interrupts
 * the task.
 *
 * ```ts
 * const login = valueMachine({
 *   schema: Schema.String,
 *   initial: "",
 *   events: { Typed: { name: Schema.String } },
 *   on: { Typed: (_, { name }) => name },
 *   task: {
 *     input: Schema.Struct({ redirectUri: Schema.String }),
 *     run: ({ value, input }) => signIn(value, input.redirectUri),
 *   },
 * })
 * form.send.Typed({ name }); form.run({ redirectUri }); form.running()
 * ```
 */
export function valueMachine<
  V,
  A,
  E,
  R,
  In = void,
  Ev extends ValueEvents = {},
  I = void,
  C = {},
>(
  options: ValueOptions<V, Ev, I, C> & {
    readonly task: ValueTask<V, In, A, E, R>
  },
): ValueMachine<
  ValueState<V, In, A, E>,
  ValueEvent<Ev> | TaskEvent<In, A, E>,
  I,
  R,
  V,
  { readonly input: In; readonly result: A; readonly error: E },
  C
>
export function valueMachine<V, Ev extends ValueEvents = {}, I = void, C = {}>(
  options: ValueOptions<V, Ev, I, C>,
): ValueMachine<ValueIdle<V>, ValueEvent<Ev>, I, never, V, never, C>
export function valueMachine(options: {
  readonly schema: Schema.Top
  readonly initial: unknown
  readonly events?: ValueEvents
  readonly on?: Record<string, (value: unknown, fields: any) => unknown>
  readonly task?: ValueTask<unknown, unknown, unknown, unknown, unknown>
  readonly computed?: Record<string, (value: unknown) => unknown>
}): unknown {
  const value = options.schema
  const declared = options.events ?? {}
  const on = options.on ?? {}
  for (const name of Object.keys(declared))
    if (typeof on[name] !== "function")
      throw new TypeError(
        `valueMachine: the event "${name}" has no handler in \`on\``,
      )
  const task = options.task
  const input = task?.input ?? Schema.Void
  const result = task?.success ?? Schema.Unknown
  const error = task?.error ?? Schema.Unknown
  const S = State(
    task === undefined
      ? { Idle: { value } }
      : {
          Idle: { value },
          Running: { value, input },
          Done: { value, result },
          Failed: { value, error },
        },
  ) as any
  const Ev = Event(
    task === undefined
      ? declared
      : {
          ...declared,
          $run: { input },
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
        ? (from: unknown) =>
            S.Idle({ value: (initial as (i: unknown) => unknown)(from) })
        : S.Idle({ value: initial }),
  } as any)
  // An event is taken in every state but Running; after Done or Failed it goes back to Idle.
  const editable = task === undefined ? [S.Idle] : [S.Idle, S.Done, S.Failed]
  for (const name of Object.keys(declared))
    machine = machine.on(editable, Ev[name], ({ state, event }: any) =>
      S.Idle({ value: on[name]!(state.value, event) }),
    )
  if (task !== undefined)
    machine = machine
      .on([S.Idle, S.Done, S.Failed], Ev.$run, ({ state, event }: any) =>
        S.Running({ value: state.value, input: event.input }),
      )
      .task(
        S.Running,
        ({ state }: any) =>
          task.run({ value: state.value, input: state.input }),
        {
          onSuccess: (done: unknown) => Ev.$succeeded({ result: done }),
          onFailure: (failed: unknown) => Ev.$failed({ error: failed }),
        },
      )
      .on(S.Running, Ev.$succeeded, ({ state, event }: any) =>
        S.Done({ value: state.value, result: event.result }),
      )
      .on(S.Running, Ev.$failed, ({ state, event }: any) =>
        S.Failed({ value: state.value, error: event.error }),
      )
      .on([S.Done, S.Failed], Ev.$reset, ({ state }: any) =>
        S.Idle({ value: state.value }),
      )
  const computed = options.computed ?? {}
  return Object.assign(machine, {
    [ValueTypeId]: { working: task !== undefined },
    // Each computed value as a function of the state, like `withComputed`'s.
    [ComputedTypeId]: Object.fromEntries(
      Object.entries(computed).map(([name, derive]) => [
        name,
        (state: { readonly value: unknown }) => derive(state.value),
      ]),
    ),
  })
}

/** Whether a machine was made by `valueMachine`, and whether it has a task. */
export const valueInfo = (
  machine: object,
): { readonly working: boolean } | undefined =>
  ValueTypeId in machine
    ? (machine as unknown as Record<typeof ValueTypeId, { working: boolean }>)[
        ValueTypeId
      ]
    : undefined
