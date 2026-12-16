import { Context, Effect, Layer, Queue, Schema, Stream } from "effect"
import { Command, Subscription } from "effect/ui"
import type { View } from "effect/ui"
import { domEffects, normalize } from "sigil/dom"
import { Actor, type Handle, type Machine } from "sigil/machine"
import { makeElements, makeSenders } from "sigil/host"
import { type Binding, HostEffects } from "sigil/render"
import { watch } from "sigil/signal"
import { owner } from "sigil/host"

/** What kit's `setup(input)` returns, and what the per-instance Layer runs the actor with. */
export interface Setup<I, P> {
  readonly input: I
  readonly provide?: Context.Context<P>
}

/**
 * Runs a machine in sigil's actor inside an effect/ui component.
 *
 * - The actor is `Actor.make` in a per-instance Layer
 *   (`Component.provide(props => TabsMachine.layer(setup, props.id))`): the instance's Scope owns it, so
 *   unmounting stops it and interrupts the work of its current state; the event log, the replay and WebMCP
 *   see it when their services are provided.
 * - `changes` is a Subscription over the actor's states, so the Model holds the state (kit's Schema).
 * - `Send` is a silent Command: `update` turns a message into `$.run(TabsMachine.send(events))`.
 * - `view` gives kit's `connect` a Handle built from the Model, and `spread` puts a part's binding on an
 *   effect/ui builder: normalized to the web's props (sigil's DOM `normalize`), values become
 *   attributes and callbacks message handlers.
 * - The actor runs with the browser's `HostEffects` (`domEffects`).
 */
export const make = <M extends Machine.AnyMachine>(machine: M) => {
  type S = Machine.StateOf<M>
  type E = Machine.EventOf<M>
  type I = Machine.InputOf<M>
  const name = machine.name
  const event = machine.eventSchema as unknown as Schema.Codec<E, unknown>

  /** This instance's running actor. */
  const CurrentActor = Context.Service<CurrentActor<M>, Handle<S, E>>(
    `@sigil/effect-ui/${name}`,
  )

  const Send = Command.Service<Send<M>>()(`${name}/Send`, {
    args: { events: Schema.Array(event) },
  })

  const layer = <P>(setup: Setup<I, P>, id: string) =>
    Send.toLayer(
      CurrentActor.use((actor) => {
        const senders = actor.send as unknown as Record<
          string,
          (fields?: object) => void
        >
        return Effect.succeed(
          ({ events }: { readonly events: ReadonlyArray<E> }) =>
            Effect.sync(() => {
              for (const next of events) senders[next._tag]?.(next)
            }),
        )
      }),
    ).pipe(
      Layer.provideMerge(
        Layer.effect(
          CurrentActor,
          (
            Actor.make(machine, {
              id,
              input: setup.input,
              ...(setup.provide === undefined
                ? {}
                : { provide: setup.provide }),
            }) as unknown as Effect.Effect<Handle<S, E>>
          ).pipe(Effect.provideService(HostEffects, domEffects)),
        ),
      ),
    )

  /** The actor's states, the current one first. */
  const states = (actor: Handle<S, E>): Stream.Stream<S> =>
    Stream.callback<S>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          owner((dispose) => {
            watch(() => {
              Queue.offerUnsafe(queue, actor.state())
            })
            return dispose
          }, undefined),
        ),
        (dispose) => Effect.sync(dispose),
      ),
    )

  const changes = <Msg>(toMessage: (state: S) => Msg) =>
    Subscription.make(
      `${name}/changes`,
      Stream.unwrap(
        CurrentActor.use((actor) =>
          Effect.succeed(Stream.map(states(actor), toMessage)),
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
    const handle: Handle<S, E> = {
      state: () => state,
      // A handler's sends are recorded, then replayed as one `Send` message.
      send: makeSenders<E>(machine.eventSchema, (next) => {
        recording?.push(next)
      }),
      matches: (tag) => state._tag === tag,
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

/** The identity of the service holding an instance's actor of `M`. */
export interface CurrentActor<M> {
  readonly _CurrentActor: M
}

/** The identity of the Command that sends events to an instance's actor of `M`. */
export interface Send<M> {
  readonly _Send: M
}

interface Loose<Msg> {
  attr(name: string, value: string | undefined): Loose<Msg>
  on(
    event: string,
    handler: (payload: unknown) => Msg | undefined,
    options?: View.EventOptions,
  ): Loose<Msg>
}
