import { Effect, Option, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Auth } from "../Auth.ts"
import { indexRoute, loginRoute, profileRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/** The login form: the name typed; `run` logs in, then opens where the guard came from. */
export const login = valueMachine({
  name: "login",
  schema: Schema.String,
  initial: "",
  events: { Typed: { username: Schema.String } },
  on: { Typed: (_, { username }) => username },
  task: {
    input: Schema.Struct({ redirect: Schema.String }),
    run: Effect.fnUntraced(function* ({ value, input }) {
      yield* (yield* Auth).login(value.trim())
      const router = yield* Router
      // `redirect` comes from the URL: a page of this app, or home.
      const back = router.parse(input.redirect)
      yield* Option.isSome(back)
        ? router.navigate(back.value.route, { ...back.value, replace: true })
        : router.navigate(indexRoute, { replace: true })
    }),
  },
})

/** Logging out drops the session, then reruns the navigation, whose guard sends the user to login. */
export const logout = valueMachine({
  name: "logout",
  task: {
    run: Effect.fnUntraced(function* () {
      yield* (yield* Auth).logout
      yield* (yield* Router).invalidate
    }),
  },
})

export const LoginPage = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof loginRoute>,
) {
  const form = yield* useMachine(login)
  const canSubmit = form.select((username) => username.trim().length > 0)
  const out = yield* useMachine(logout)
  const username = () => match.context().username
  const loggedIn = (
    <section>
      <p>
        Logged in as{" "}
        <strong>{() => Option.getOrElse(username(), () => "")}</strong>
      </p>
      <button class={styles.button} onClick={() => out.run()}>
        Log out
      </button>
    </section>
  )
  const loggedOut = (
    <section>
      <h2>Login</h2>
      <p>You must log in!</p>
      <form
        class={styles.row}
        onSubmit={(event) => {
          event.preventDefault()
          form.run({ redirect: match.search().redirect ?? "/" })
        }}
      >
        <input
          class={styles.input}
          aria-label="Username"
          placeholder="Username"
          value={form.value}
          onInput={(event) =>
            form.send.Typed({
              username: (event.target as HTMLInputElement).value,
            })
          }
        />
        <button
          class={styles.button}
          disabled={() => !canSubmit() || form.running()}
        >
          Login
        </button>
      </form>
    </section>
  )
  return <div>{() => (Option.isSome(username()) ? loggedIn : loggedOut)}</div>
})

export const ProfilePage = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof profileRoute>,
) {
  const out = yield* useMachine(logout)
  return (
    <section>
      <h2>Profile</h2>
      <p>
        Username: <strong>{() => match.context().username}</strong>
      </p>
      <button class={styles.button} onClick={() => out.run()}>
        Log out
      </button>
    </section>
  )
})
