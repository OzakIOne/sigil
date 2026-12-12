import { Context, Effect, Layer, Option, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"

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
  state: SessionState,
  event: SessionEvent,
  initial: SessionState.SignedOut,
})
  .on(SessionState.SignedOut, SessionEvent.SignIn, ({ event }) =>
    SessionState.SignedIn({ user: event.user }),
  )
  .on(SessionState.SignedIn, SessionEvent.SignOut, () => SessionState.SignedOut)

/** The session actor as a service: guards read it, pages send it events. */
export class Session extends Context.Service<
  Session,
  {
    readonly user: () => Option.Option<string>
    readonly signIn: (name: string) => Effect.Effect<void>
    readonly signOut: Effect.Effect<void>
  }
>()("sigil-notes/Session") {
  static readonly layer = Layer.effect(
    Session,
    Effect.gen(function* () {
      // Stopped when the Layer's Scope closes.
      const actor = yield* Machine.scoped(Machine.spawn(sessionMachine))
      yield* actor.start
      return Session.of({
        user: () => {
          const state = actor.client.getSnapshot()
          return state._tag === "SignedIn"
            ? Option.some(state.user)
            : Option.none()
        },
        signIn: (user) =>
          Effect.asVoid(actor.call(SessionEvent.SignIn({ user }))),
        signOut: Effect.asVoid(actor.call(SessionEvent.SignOut)),
      })
    }),
  )
}
