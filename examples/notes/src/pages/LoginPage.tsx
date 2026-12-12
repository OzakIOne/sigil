import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { useMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Session } from "../Session.ts"
import { loginRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

const fields = { name: Schema.String, redirect: Schema.String }
const LoginState = State({ Editing: fields, SigningIn: fields })
const LoginEvent = Event({
  Typed: { name: Schema.String },
  Submit: {},
  Done: {},
})

/** Signing in is a state: its task runs once, and a second click while it runs is ignored. */
const login = Machine.make({
  state: LoginState,
  event: LoginEvent,
  initial: (redirect: string) => LoginState.Editing({ name: "ada", redirect }),
})
  .on(LoginState.Editing, LoginEvent.Typed, ({ state, event }) =>
    LoginState.Editing.with(state, { name: event.name }),
  )
  .on(LoginState.Editing, LoginEvent.Submit, ({ state }) =>
    LoginState.SigningIn.with(state, {}),
  )
  .task(
    LoginState.SigningIn,
    ({ state }) =>
      Effect.gen(function* () {
        yield* (yield* Session).signIn(state.name)
        yield* (yield* Router).navigate(state.redirect, { replace: true })
      }),
    { onSuccess: () => LoginEvent.Done },
  )
  .on(LoginState.SigningIn, LoginEvent.Done, ({ state }) =>
    LoginState.Editing.with(state, {}),
  )

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof loginRoute>,
) {
  const form = yield* useMachine(login, {
    input: match.search().redirect ?? "/",
  })
  return (
    <section>
      <h1>Sign in</h1>
      <input
        class={styles.input}
        value={form.select((s) => s.name)}
        onInput={(event) =>
          form.send(
            LoginEvent.Typed({
              name: (event.target as HTMLInputElement).value,
            }),
          )
        }
      />
      <button
        class={styles.button}
        onClick={() => form.send(LoginEvent.Submit)}
      >
        Sign in
      </button>
    </section>
  )
})
