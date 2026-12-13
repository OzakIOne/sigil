import { Context, Effect, Layer, Option, Schema } from "effect"
import { Actor, Event, Machine, State } from "sigil/machine"
import type { Accessor } from "sigil/signal"

export const SessionState = State({
  SignedOut: {},
  SignedIn: { user: Schema.String },
})
export const SessionEvent = Event({
  SignIn: { user: Schema.String },
  SignOut: {},
})

/** Who is signed in: the only writer is this machine's actor. */
export const sessionMachine = Machine.make({
  name: "session",
  state: SessionState,
  event: SessionEvent,
  initial: SessionState.SignedOut,
})
  .on(SessionState.SignedOut, SessionEvent.SignIn, ({ event }) =>
    SessionState.SignedIn({ user: event.user }),
  )
  .on(SessionState.SignedIn, SessionEvent.SignOut, () => SessionState.SignedOut)

/**
 * The session actor as a service: guards and views read `user`, pages send
 * it events. Its actor is in the event log, the replay and WebMCP like any
 * component's machine.
 */
export class Session extends Context.Service<
  Session,
  {
    /** Who is signed in; a view that reads it updates when it changes. */
    readonly user: Accessor<Option.Option<string>>
    readonly signIn: (name: string) => Effect.Effect<void>
    readonly signOut: Effect.Effect<void>
  }
>()("sigil-notes/Session") {
  static readonly layer = Layer.effect(
    Session,
    Effect.gen(function* () {
      // Stopped when the Layer's Scope closes.
      const session = yield* Actor.make(sessionMachine)
      return Session.of({
        user: session.select((state) =>
          state._tag === "SignedIn" ? Option.some(state.user) : Option.none(),
        ),
        signIn: (user) => Effect.sync(() => session.send.SignIn({ user })),
        signOut: Effect.sync(() => session.send.SignOut()),
      })
    }),
  )
}
