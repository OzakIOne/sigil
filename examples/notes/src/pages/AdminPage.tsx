import { Effect, Schema } from "effect"
import { valueMachine, useMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Session } from "../Session.ts"
import { adminRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/** Signing out drops the session, then reruns the guard, which redirects to the login page. */
const signOut = valueMachine({
  schema: Schema.Void,
  initial: undefined,
  task: {
    run: Effect.fnUntraced(function* () {
      yield* (yield* Session).signOut
      yield* (yield* Router).invalidate
    }),
  },
})

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof adminRoute>,
) {
  const session = yield* useMachine(signOut, {
    name: "sign-out",
    tools: { run: "Signs the user out." },
  })
  return (
    <section>
      <h1>Admin</h1>
      <p>
        {() =>
          `Signed in as ${match.context().user}. The user came from beforeLoad's context.`
        }
      </p>
      <button class={styles.button} onClick={() => session.run()}>
        Sign out
      </button>
    </section>
  )
})
