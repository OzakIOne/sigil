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
  value: Schema.String,
  initial: "ada",
  on: (fields) => ({
    Typed: fields({ name: Schema.String }, (_, { name }) => name),
  }),
  arg: Schema.String,
  run: Effect.fnUntraced(function* (name: string, redirect: string) {
    yield* (yield* Session).signIn(name)
    yield* (yield* Router).navigate(redirect, { replace: true })
  }),
})

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof loginRoute>,
) {
  const form = yield* useMachine(login)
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
        onClick={() => form.run(match.search().redirect ?? "/")}
      >
        Sign in
      </button>
    </section>
  )
})
