import { Effect, Schema } from "effect"
import { Event } from "effect-machine"
import { taskMachine, useMachine, valueMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Session } from "../Session.ts"
import { loginRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

const NameEvent = Event({ Typed: { name: Schema.String } })

/** The name in the field. */
const nameField = valueMachine({
  value: Schema.String,
  initial: "ada",
  event: NameEvent,
  update: (_, event) => event.name,
})

/** Signing in is a task: it runs once, and a second click while it runs is ignored. */
const signIn = taskMachine({
  input: Schema.Struct({ name: Schema.String, redirect: Schema.String }),
  run: Effect.fnUntraced(function* ({ name, redirect }) {
    yield* (yield* Session).signIn(name)
    yield* (yield* Router).navigate(redirect, { replace: true })
  }),
})

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof loginRoute>,
) {
  const field = yield* useMachine(nameField)
  const name = field.select((s) => s.value)
  const signingIn = yield* useMachine(signIn)
  return (
    <section>
      <h1>Sign in</h1>
      <input
        class={styles.input}
        value={name}
        onInput={(event) =>
          field.send(
            NameEvent.Typed({
              name: (event.target as HTMLInputElement).value,
            }),
          )
        }
      />
      <button
        class={styles.button}
        onClick={() =>
          signingIn.send(
            signIn.run({
              name: name(),
              redirect: match.search().redirect ?? "/",
            }),
          )
        }
      >
        Sign in
      </button>
    </section>
  )
})
