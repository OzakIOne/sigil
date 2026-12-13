import { Context, Effect, Layer, Option, Schema } from "effect"
import { Actor, Event, Machine, State } from "sigil/machine"

export const AuthState = State({
  LoggedOut: {},
  LoggedIn: { username: Schema.String },
})
export const AuthEvent = Event({
  Login: { username: Schema.String },
  Logout: {},
})

/** Who is logged in; this machine's actor is the only writer. */
export const authMachine = Machine.make({
  name: "auth",
  state: AuthState,
  event: AuthEvent,
  initial: AuthState.LoggedOut,
})
  .on(AuthState.LoggedOut, AuthEvent.Login, ({ event }) =>
    AuthState.LoggedIn({ username: event.username }),
  )
  .on(AuthState.LoggedIn, AuthEvent.Logout, () => AuthState.LoggedOut)

/**
 * The auth actor as a service: the guard (`beforeLoad`) reads it, the login
 * and profile pages send it events. TanStack passes a mutable `auth` object
 * through the router context; here the guard yields the service.
 */
export class Auth extends Context.Service<
  Auth,
  {
    readonly username: () => Option.Option<string>
    readonly login: (username: string) => Effect.Effect<void>
    readonly logout: Effect.Effect<void>
  }
>()("sigil-kitchen-sink/Auth") {
  static readonly layer = Layer.effect(
    Auth,
    Effect.gen(function* () {
      const actor = yield* Actor.make(authMachine)
      return Auth.of({
        username: () => {
          const state = actor.state()
          return state._tag === "LoggedIn"
            ? Option.some(state.username)
            : Option.none()
        },
        login: (username) => Effect.sync(() => actor.send.Login({ username })),
        logout: Effect.sync(() => actor.send.Logout()),
      })
    }),
  )
}
