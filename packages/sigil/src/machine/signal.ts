import { Context, Effect, type Scope } from "effect"
import {
  combineInspectors,
  Machine as EffectMachine,
  InspectorService,
  makeInspector,
  type MachineType,
} from "effect-machine"
import { EventLog, note } from "../log/log.ts"
import { signal } from "../signal/core.ts"
import { Elements, type Handle, makeElements, type Tagged } from "./machine.ts"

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

export interface UseMachineOptions<I, P = never> {
  /** The machine's input, when its `initial` takes one. */
  readonly input?: I
  /** Services the actor needs beyond the owner's, such as a component's options. */
  readonly provide?: Context.Context<P>
  /** Base for element ids; defaults to a unique `<name>-<n>`. */
  readonly id?: string
  /** Name used in element ids and inspection. */
  readonly name?: string
}

/**
 * Spawns an `effect-machine` actor for the current component, the analogue of
 * zag's `useMachine`; yield it in a component body. The actor runs with the
 * component's services, its own `Elements` and `options.provide`, so the
 * machine's other services become the component's. Its state is mirrored
 * into a signal. It belongs to the component's Scope: removing the
 * component stops it, and closing the render's Scope waits until the current
 * state's work has been interrupted. Sending from an event handler is
 * processed before `send` returns.
 */
export const useMachine = <
  S extends Tagged,
  E extends Tagged,
  R,
  I = void,
  P = never,
>(
  machine: AnyMachine<S, E, R, I>,
  options: UseMachineOptions<I, P> = {},
): Effect.Effect<Handle<S, E>, never, Exclude<R, Elements | P> | Scope.Scope> =>
  Effect.gen(function* () {
    const elements = makeElements(options.name ?? "machine", options.id)
    // With an event log, the actor's transitions are recorded through an inspector.
    const name = options.name ?? "machine"
    const logged = (yield* EventLog).enabled
      ? makeInspector((event) =>
          event.type === "@machine.transition"
            ? note("transition", name, {
                actor: event.actorId,
                from: event.fromState._tag,
                to: event.toState._tag,
                event: event.event._tag,
              })
            : undefined,
        )
      : undefined
    const ambient = yield* Effect.serviceOption(InspectorService)
    const inspector =
      logged === undefined || ambient._tag === "None"
        ? logged
        : combineInspectors(ambient.value, logged)
    const actor = yield* EffectMachine.scoped(
      EffectMachine.spawn(
        machine as AnyMachine<S, E, R, void>,
        { input: options.input } as never,
      ),
    ).pipe(
      Effect.provideService(Elements, elements),
      inspector === undefined
        ? (self) => self
        : Effect.provideService(InspectorService, inspector),
      Effect.provide(
        (options.provide ?? Context.empty()) as Context.Context<P>,
      ),
    )
    yield* actor.start
    const state = signal(actor.client.getSnapshot())
    const unsubscribe = actor.client.subscribe((next) => state.set(next))
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    return {
      state,
      send: actor.client.send,
      matches: (...tags: ReadonlyArray<S["_tag"]>) =>
        tags.includes(state()._tag as S["_tag"]),
      actor,
      elements,
    } satisfies Handle<S, E>
  }) as Effect.Effect<
    Handle<S, E>,
    never,
    Exclude<R, Elements | P> | Scope.Scope
  >
