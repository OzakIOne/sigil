import { Context, Effect, Layer, Option, Schema } from "effect"
import { Actor, Event, Machine, State } from "sigil/machine"
import { KeyValueStore } from "effect/persistence"

export const Session = Schema.Struct({
  userId: Schema.String,
  email: Schema.String,
  name: Schema.String,
})
export type Session = typeof Session.Type

const SESSION_STORAGE_KEY = "auth_session"

/** effect/ui's `SessionStore`, unchanged: the session in a `KeyValueStore`. */
export class SessionStore extends Context.Service<
  SessionStore,
  {
    readonly get: Effect.Effect<
      Option.Option<Session>,
      KeyValueStore.KeyValueStoreError | Schema.SchemaError
    >
    readonly set: (
      session: Session,
    ) => Effect.Effect<
      void,
      KeyValueStore.KeyValueStoreError | Schema.SchemaError
    >
    readonly remove: Effect.Effect<void, KeyValueStore.KeyValueStoreError>
  }
>()("from-effect-ui/auth/SessionStore") {
  static readonly layer = Layer.effect(
    SessionStore,
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(
        yield* KeyValueStore.KeyValueStore,
        Session,
      )
      return SessionStore.of({
        get: store.get(SESSION_STORAGE_KEY),
        set: (session) => store.set(SESSION_STORAGE_KEY, session),
        remove: store.remove(SESSION_STORAGE_KEY),
      })
    }),
  )
}

/**
 * Who is signed in. effect/ui holds it in the root Model
 * (`LoggedOut | LoggedIn`), read into the root's props before it mounts;
 * here a machine holds it, started from the stored session, and route
 * guards read it.
 */
export const SessionState = State({
  LoggedOut: {},
  LoggedIn: { session: Session },
})
export const SessionEvent = Event({
  SignedIn: { session: Session },
  SignedOut: {},
})

export const sessionMachine = Machine.make({
  name: "session",
  state: SessionState,
  event: SessionEvent,
  initial: (stored: Option.Option<Session>) =>
    Option.match(stored, {
      onNone: () => SessionState.LoggedOut,
      onSome: (session) => SessionState.LoggedIn({ session }),
    }),
})
  .on(SessionState.LoggedOut, SessionEvent.SignedIn, ({ event }) =>
    SessionState.LoggedIn({ session: event.session }),
  )
  .on(
    SessionState.LoggedIn,
    SessionEvent.SignedOut,
    () => SessionState.LoggedOut,
  )

/** The session actor as a service: guards read it, pages sign in and out with it. */
export class CurrentSession extends Context.Service<
  CurrentSession,
  {
    readonly get: Effect.Effect<Option.Option<Session>>
    /** Saves the session (a failure is logged, as effect/ui's `LogError` does) and signs in. */
    readonly signIn: (session: Session) => Effect.Effect<void>
    readonly signOut: Effect.Effect<void>
  }
>()("from-effect-ui/auth/CurrentSession") {
  static readonly layer = Layer.effect(
    CurrentSession,
    Effect.gen(function* () {
      const store = yield* SessionStore
      const stored = yield* store.get.pipe(
        Effect.orElseSucceed(() => Option.none<Session>()),
      )
      const actor = yield* Actor.make(sessionMachine, { input: stored })
      return CurrentSession.of({
        get: Effect.sync(() => {
          const state = actor.state()
          return state._tag === "LoggedIn"
            ? Option.some(state.session)
            : Option.none()
        }),
        signIn: (session) =>
          store.set(session).pipe(
            Effect.catch((error) =>
              Effect.logError("Failed to save session:", error.message),
            ),
            Effect.andThen(Effect.sync(() => actor.send.SignedIn({ session }))),
          ),
        signOut: store.remove.pipe(
          Effect.catch((error) =>
            Effect.logError("Failed to clear session:", error.message),
          ),
          Effect.andThen(Effect.sync(() => actor.send.SignedOut())),
        ),
      })
    }),
  )
}
