import { Effect } from "effect"
import { Event, Machine, State } from "effect-machine"
import { useMachine } from "sigil/machine"
import { type Route, Router } from "sigil/router"
import { Session } from "../Session.ts"
import { adminRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

const SignOutState = State({ Idle: {}, SigningOut: {} })
const SignOutEvent = Event({ SignOut: {}, Done: {} })

/** Signing out drops the session, then reruns the guard, which redirects to the login page. */
const signOut = Machine.make({
  state: SignOutState,
  event: SignOutEvent,
  initial: SignOutState.Idle,
})
  .on(SignOutState.Idle, SignOutEvent.SignOut, () => SignOutState.SigningOut)
  .task(
    SignOutState.SigningOut,
    () =>
      Effect.gen(function* () {
        yield* (yield* Session).signOut
        yield* (yield* Router).invalidate
      }),
    { onSuccess: () => SignOutEvent.Done },
  )
  .on(SignOutState.SigningOut, SignOutEvent.Done, () => SignOutState.Idle)

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof adminRoute>,
) {
  const session = yield* useMachine(signOut)
  return (
    <section>
      <h1>Admin</h1>
      <p>
        {() =>
          `Signed in as ${match.context().user}. The user came from beforeLoad's context.`
        }
      </p>
      <button
        class={styles.button}
        onClick={() => session.send(SignOutEvent.SignOut)}
      >
        Sign out
      </button>
    </section>
  )
})
