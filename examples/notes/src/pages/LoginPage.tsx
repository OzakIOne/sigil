import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Session } from "../Session.ts"
import { loginRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * The form: the name in the field. `run` signs in with it and navigates to
 * the page given at the click; a second click while it runs is ignored.
 */
const login = valueMachine({
  schema: Schema.String,
  initial: "ada",
  events: { Typed: { name: Schema.String } },
  on: { Typed: (_, { name }) => name },
  task: {
    input: Schema.Struct({ redirectUri: Schema.String }),
    run: Effect.fnUntraced(function* ({ value, input }) {
      yield* (yield* Session).signIn(value)
      yield* (yield* Router).navigate(input.redirectUri, { replace: true })
    }),
  },
})

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof loginRoute>,
) {
  const form = yield* useMachine(login, {
    name: "login",
    tools: {
      description: "The sign-in form; its value is the user name typed.",
      events: { Typed: "Types a user name in the field." },
      run: "Signs in with the name typed, then opens redirectUri.",
    },
  })
  return (
    <section>
      <h1>Sign in</h1>
      <input
        class={styles.input}
        value={form.value}
        onInput={(event) =>
          form.send.Typed({ name: (event.target as HTMLInputElement).value })
        }
      />
      <button
        class={styles.button}
        onClick={() =>
          form.run({ redirectUri: match.search().redirect ?? "/" })
        }
      >
        Sign in
      </button>
    </section>
  )
})
