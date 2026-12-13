import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Session } from "../Session.ts"
import { loginRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * The form: the name in the field and where to go once signed in. `run` signs
 * in and navigates; a second click while it runs is ignored.
 */
const login = valueMachine({
  value: Schema.Struct({ name: Schema.String, redirect: Schema.String }),
  initial: (redirect: string) => ({ name: "ada", redirect }),
  events: { Typed: { name: Schema.String } },
  update: (value, event) => ({ ...value, name: event.name }),
  run: Effect.fnUntraced(function* ({ name, redirect }) {
    yield* (yield* Session).signIn(name)
    yield* (yield* Router).navigate(redirect, { replace: true })
  }),
})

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
        value={form.select((s) => s.value.name)}
        onInput={(event) =>
          form.send(
            login.events.Typed({
              name: (event.target as HTMLInputElement).value,
            }),
          )
        }
      />
      <button class={styles.button} onClick={() => form.send(login.run)}>
        Sign in
      </button>
    </section>
  )
})
