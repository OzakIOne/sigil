/* eslint-disable typescript/no-explicit-any -- the machines are built from schemas whose variants are only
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
 * Two shorter ways to write the machines most components need. Each returns
 * an ordinary effect-machine machine for `useMachine`: the same actor, the
 * same event log entries and the same `select` / `project`, not a second way
 * to hold state.
 */

/** The one state of a value machine. */
export interface ValueState<V> {
  readonly _tag: "Value"
  readonly value: V
}

/** A machine of one value, its events and the pure function that applies them. */
export type ValueMachine<V, Ev, I = void> = MachineType<
  ValueState<V>,
  Ev,
  never,
  any,
  any,
  I,
  any
>

/**
 * A value and the events that change it, Elm's `update`: a flag, a counter,
 * the text of a field. `update` is pure; work that takes time is a task
 * machine. `initial` may be a function of the `useMachine` input.
 *
 * ```ts
 * const Flag = Event({ Toggle: {}, Set: { to: Schema.Boolean } })
 * const open = valueMachine({
 *   value: Schema.Boolean,
 *   initial: false,
 *   event: Flag,
 *   update: (value, event) => (event._tag === "Toggle" ? !value : event.to),
 * })
 * const handle = yield* useMachine(open)
 * handle.send(Flag.Toggle); handle.select((s) => s.value)
 * ```
 */
export function valueMachine<
  V,
  D extends Record<string, Schema.Struct.Fields>,
>(options: {
  readonly value: Schema.Codec<V, unknown>
  readonly initial: V
  readonly event: MachineEventSchema<D>
  readonly update: (value: V, event: MachineEventSchema<D>["Type"]) => V
}): ValueMachine<V, MachineEventSchema<D>["Type"]>
export function valueMachine<
  V,
  D extends Record<string, Schema.Struct.Fields>,
  I,
>(options: {
  readonly value: Schema.Codec<V, unknown>
  readonly initial: (input: I) => V
  readonly event: MachineEventSchema<D>
  readonly update: (value: V, event: MachineEventSchema<D>["Type"]) => V
}): ValueMachine<V, MachineEventSchema<D>["Type"], I>
export function valueMachine(options: {
  readonly value: Schema.Top
  readonly initial: unknown
  readonly event: MachineEventSchema<any>
  readonly update: (value: unknown, event: any) => unknown
}): unknown {
  const state = State({ Value: { value: options.value } }) as any
  const initial = options.initial
  let machine: any = Machine.make({
    state,
    event: options.event,
    initial:
      typeof initial === "function"
        ? (input: unknown) =>
            state.Value({ value: (initial as (i: unknown) => unknown)(input) })
        : state.Value({ value: initial }),
  } as any)
  for (const tag of Object.keys(options.event.variants))
    machine = machine.onAny(
      (options.event as any)[tag],
      ({ state: current, event }: any) =>
        state.Value({ value: options.update(current.value, event) }),
    )
  return machine
}

/** The states of a task machine. `Running` has no `Run` transition: a second run while one goes on is ignored. */
export type TaskState<I, A, E> =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Running"; readonly input: I }
  | { readonly _tag: "Done"; readonly input: I; readonly value: A }
  | { readonly _tag: "Failed"; readonly input: I; readonly error: E }

export type TaskEvent<I, A, E> =
  | { readonly _tag: "Run"; readonly input: I }
  | { readonly _tag: "Succeeded"; readonly value: A }
  | { readonly _tag: "Failed"; readonly error: E }
  | { readonly _tag: "Reset" }

export interface TaskMachine<I, A, E, R> extends MachineType<
  TaskState<I, A, E>,
  TaskEvent<I, A, E>,
  R,
  any,
  any,
  void,
  any
> {
  /** The event that starts a run with `input`; ignored while one is running. */
  readonly run: (
    ...input: [I] extends [void] ? [] : [input: I]
  ) => TaskEvent<I, A, E>
  /** The event that goes back to `Idle` from `Done` or `Failed`. */
  readonly reset: TaskEvent<I, A, E>
}

/**
 * One piece of work the user starts, such as saving or signing in, as a
 * machine: `Idle` → `Run` → `Running` (the task runs) → `Done` or `Failed`,
 * and `Run` again from either, or `Reset` to `Idle`. A `Run` while `Running`
 * is ignored, so a double click saves once; removing the component
 * interrupts the run. `input`, `success` and `failure` are the Schemas of
 * what it takes, gives and fails with (`Void`, `Unknown`, `Unknown` by
 * default; give them to dehydrate the state on the server).
 *
 * ```ts
 * const save = taskMachine({ input: Schema.String, run: (title) => notes.create(title) })
 * const saving = yield* useMachine(save)
 * h.button({ disabled: saving.select((s) => s._tag === "Running"),
 *            onClick: () => saving.send(save.run("Note 4")) }, "Add")
 * ```
 */
export const taskMachine = <A, E, R, I = void>(options: {
  readonly input?: Schema.Codec<I, unknown>
  readonly success?: Schema.Codec<A, unknown>
  readonly failure?: Schema.Codec<E, unknown>
  readonly run: (input: I) => Effect.Effect<A, E, R>
}): TaskMachine<I, A, E, R> => {
  const input = options.input ?? Schema.Void
  const value = options.success ?? Schema.Unknown
  const error = options.failure ?? Schema.Unknown
  const S = State({
    Idle: {},
    Running: { input },
    Done: { input, value },
    Failed: { input, error },
  }) as any
  const Ev = Event({
    Run: { input },
    Succeeded: { value },
    Failed: { error },
    Reset: {},
  }) as any
  const machine: any = Machine.make({
    state: S,
    event: Ev,
    initial: S.Idle,
  } as any)
    .on([S.Idle, S.Done, S.Failed], Ev.Run, ({ event }: any) =>
      S.Running({ input: event.input }),
    )
    .task(S.Running, ({ state }: any) => options.run(state.input), {
      onSuccess: (result: unknown) => Ev.Succeeded({ value: result }),
      onFailure: (failure: unknown) => Ev.Failed({ error: failure }),
    })
    .on(S.Running, Ev.Succeeded, ({ state, event }: any) =>
      S.Done({ input: state.input, value: event.value }),
    )
    .on(S.Running, Ev.Failed, ({ state, event }: any) =>
      S.Failed({ input: state.input, error: event.error }),
    )
    .on([S.Done, S.Failed], Ev.Reset, () => S.Idle)
  return Object.assign(machine, {
    run: (...args: Array<unknown>) => Ev.Run({ input: args[0] }),
    reset: Ev.Reset,
  })
}
