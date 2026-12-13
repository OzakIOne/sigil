import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"
import { Link, Outlet, Router } from "sigil/router"
import { watch } from "sigil/signal"
import { Api } from "../Api.ts"
import {
  dashboardRoute,
  expensiveRoute,
  indexRoute,
  longRoute,
  loginRoute,
  profileRoute,
  routeA,
  routeB,
} from "../routes.tsx"
import { styles } from "../styles.ts"

/** The artificial loader delay the sandbox panel picks (TanStack keeps it in sessionStorage). */
export const loaderDelay = valueMachine({
  name: "loader-delay",
  schema: Schema.Number,
  initial: 500,
  events: { Pick: { ms: Schema.Number } },
  on: { Pick: (_, { ms }) => ms },
})

const presets = [
  ["Fast", 150],
  ["Fast 3G", 500],
  ["Slow 3G", 2000],
] as const

export const Shell = Effect.fnUntraced(function* () {
  const router = yield* Router
  const api = yield* Api
  const delay = yield* useMachine(loaderDelay)
  // The Api is outside the app; a watcher tells it the machine's value.
  watch(() => api.setDelays({ loader: delay.value() }))
  const pending = router.pending
  return (
    <div class={styles.shell}>
      <div
        role="progressbar"
        aria-label="Loading the next page"
        aria-busy={() => (pending() ? "true" : "false")}
        class={() => (pending() ? styles.progressActive : styles.progress)}
      />
      <header class={styles.header}>
        <h1>Kitchen Sink</h1>
        <span class={styles.muted}>
          {() =>
            router
              .meta()
              .flatMap((meta) => (meta.breadcrumb ? [meta.breadcrumb] : []))
              .join(" / ")
          }
        </span>
      </header>
      <div class={styles.body}>
        <nav aria-label="Main" class={styles.side}>
          <Link class={styles.link} to={indexRoute}>
            Home
          </Link>
          <Link class={styles.link} to={dashboardRoute}>
            Dashboard
          </Link>
          <Link class={styles.link} to={expensiveRoute}>
            Expensive
          </Link>
          <Link class={styles.link} to={routeA}>
            Pathless Layout A
          </Link>
          <Link class={styles.link} to={routeB}>
            Pathless Layout B
          </Link>
          <Link class={styles.link} to={profileRoute}>
            Profile
          </Link>
          <Link class={styles.link} to={loginRoute}>
            Login
          </Link>
          <Link class={styles.link} to={longRoute}>
            Long page
          </Link>
          <section aria-label="Sandbox" class={styles.panel}>
            <p>{() => `Loader delay: ${delay.value()}ms`}</p>
            <div class={styles.row}>
              {presets.map(([label, ms]) => (
                <button
                  class={styles.button}
                  onClick={() => delay.send.Pick({ ms })}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        </nav>
        <main class={styles.main}>
          <Outlet />
        </main>
      </div>
    </div>
  )
})
