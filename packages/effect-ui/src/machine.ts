import { Context, Effect, Layer, Schema, Stream } from "effect"
import { type ActorRef, Machine, type MachineType } from "effect-machine"
import { Command, Subscription } from "effect/ui"
import type { View } from "effect/ui"
import { domEffects, normalize } from "sigil/dom"
import {
  Elements,
  type Handle,
  makeElements,
  makeSenders,
  type Tagged,
} from "sigil/machine"
import { type Binding, HostEffects } from "sigil/render"

/** Any effect-machine machine with states `S`, events `E`, services `R` and input `I`. */
/* eslint-disable typescript/no-explicit-any -- schema-definition and output slots vary per machine */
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

/** What kit's `setup(input)` returns, and what the per-instance Layer runs the actor with. */
export interface Setup<I, P> {
  readonly input: I
  readonly provide?: Context.Context<P>
}

/**
 * Runs an `effect-machine` actor inside an effect/ui component.
 *
 * - The actor lives in a per-instance Layer (`Component.provide(props => binding.layer(setup, props.id))`):
 *   the instance's Scope owns it, so unmounting stops it and interrupts the work of its current state.
 * - `changes` is a Subscription over `actor.changes`, so the Model holds the state (kit's Schema).
 * - `Send` is a silent Command: `update` turns a message into `$.run(binding.send(events))`.
 * - `view` gives kit's `connect` a Handle built from the Model, and `spread` puts a part's binding on an
 *   effect/ui builder: normalized to the web's props (sigil's DOM `normalize`), values become
 *   attributes and callbacks message handlers.
 * - The actor runs with the browser's `HostEffects` (`domEffects`).
 */
export const make = <S extends Tagged, E extends Tagged, R, I>(
  machine: AnyMachine<S, E, R, I>,
  name: string,
) => {
  const event = machine.eventSchema as Schema.Codec<E, unknown>
  const live = new Map<string, ActorRef<S, E>>()

  class CurrentActor extends Context.Service<CurrentActor, ActorRef<S, E>>()(
    `@sigil/effect-ui/${name}`,
  ) {}

  class Send extends Command.Service<Send>()(`${name}/Send`, {
    args: { events: Schema.Array(event) },
  }) {}

  const layer = <P>(setup: Setup<I, P>, id: string) =>
    Send.toLayer(
      CurrentActor.use((actor) =>
        Effect.succeed(({ events }: { readonly events: ReadonlyArray<E> }) =>
          Effect.sync(() => {
            for (const next of events) actor.client.send(next)
          }),
        ),
      ),
    ).pipe(
      Layer.provideMerge(
        Layer.effect(
          CurrentActor,
          Effect.acquireRelease(
            Effect.gen(function* () {
              const actor = yield* Machine.spawn(
                machine as AnyMachine<S, E, R, void>,
                { id, input: setup.input } as never,
              )
              yield* actor.start
              live.set(id, actor)
              return actor
            }).pipe(
              Effect.provideService(Elements, makeElements(name, id)),
              Effect.provideService(HostEffects, domEffects),
              Effect.provide(
                (setup.provide ?? Context.empty()) as Context.Context<P>,
              ),
            ),
            (actor) =>
              Effect.sync(() => {
                live.delete(id)
                actor.client.stop()
              }),
          ),
        ),
      ),
    )

  const changes = <Msg>(toMessage: (state: S) => Msg) =>
    Subscription.make(
      `${name}/changes`,
      Stream.unwrap(
        CurrentActor.use((actor) =>
          Effect.succeed(Stream.map(actor.changes, toMessage)),
        ),
      ),
    )

  const view = <Msg>(context: {
    readonly state: S
    readonly id: string
    readonly sent: (events: ReadonlyArray<E>) => Msg
  }) => {
    const { state, id } = context
    let recording: Array<E> | undefined
    const handle: Handle<S, E> & { readonly actor: ActorRef<S, E> } = {
      state: () => state,
      // A handler's sends are recorded, then replayed as one `Send` message.
      send: makeSenders<E>(machine.eventSchema, (next) => {
        recording?.push(next)
      }),
      matches: (...tags) => tags.includes(state._tag as S["_tag"]),
      get actor() {
        const actor = live.get(id)
        if (actor === undefined)
          throw new Error(`${name} "${id}" read its actor before its Layer ran`)
        return actor
      },
      elements: makeElements(name, id),
    }

    const replay = (
      callback: (payload: unknown) => void,
      payload: unknown,
    ): Msg | undefined => {
      recording = []
      callback({ ...(payload as object), preventDefault: () => {} })
      const events = recording
      recording = undefined
      return events.length > 0 ? context.sent(events) : undefined
    }

    const spread = <B extends object>(builder: B, binding: Binding): B => {
      let out = builder as unknown as Loose<Msg>
      const props: Record<string, unknown> = { ...normalize(binding) }
      // effect/ui's keydown payload is already a key press: `{ key, shift, ctrl, meta }`.
      const { onKey } = binding
      if (onKey !== undefined)
        props["onKeyDown"] = (payload: {
          readonly key: string
          readonly shift: boolean
          readonly ctrl: boolean
          readonly meta: boolean
        }) =>
          onKey({
            key: payload.key,
            shift: payload.shift,
            ctrl: payload.ctrl || payload.meta,
          })
      for (const [key, value] of Object.entries(props)) {
        if (key.startsWith("on") && typeof value === "function") {
          out = out.on(
            key.slice(2).toLowerCase(),
            (payload: unknown) =>
              replay(value as (payload: unknown) => void, payload),
            { preventDefault: true },
          )
        } else if (value === undefined || value === null || value === false) {
          out = out.attr(key, undefined)
        } else {
          out = out.attr(key, value === true ? "" : String(value))
        }
      }
      return out as unknown as B
    }

    return { handle, spread }
  }

  return {
    CurrentActor,
    Send,
    layer,
    changes,
    view,
    send: (events: ReadonlyArray<E>) => Send.make({ events }),
  }
}

interface Loose<Msg> {
  attr(name: string, value: string | undefined): Loose<Msg>
  on(
    event: string,
    handler: (payload: unknown) => Msg | undefined,
    options?: View.EventOptions,
  ): Loose<Msg>
}
