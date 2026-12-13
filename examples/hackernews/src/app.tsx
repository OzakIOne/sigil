import { Effect } from "effect"
import { Link, Outlet, Route, Router } from "sigil/router"
import { FeedPage } from "./pages/FeedPage.tsx"
import { feedRoute, rootRoute, storyRoute, userRoute } from "./routes.tsx"
import { styles } from "./styles.ts"

/**
 * The shell: the nav, a bar while a navigation loads, and the page. Links
 * preload their route's data on hover (the router's default), as
 * SolidStart's `preload` + `query` and Solid 2's `intentPreload()` do.
 */
const Shell = Effect.fnUntraced(function* () {
  const router = yield* Router
  const pending = router.pending
  return (
    <div>
      <header class={styles.header}>
        <nav class={styles.headerInner}>
          <Link class={styles.navLink} to={feedRoute} exact>
            <strong>HN</strong>
          </Link>
          <Link class={styles.navLink} to={feedRoute} params={{ feed: "new" }}>
            <strong>New</strong>
          </Link>
          <Link class={styles.navLink} to={feedRoute} params={{ feed: "show" }}>
            <strong>Show</strong>
          </Link>
          <Link class={styles.navLink} to={feedRoute} params={{ feed: "ask" }}>
            <strong>Ask</strong>
          </Link>
          <Link class={styles.navLink} to={feedRoute} params={{ feed: "job" }}>
            <strong>Jobs</strong>
          </Link>
          <a
            class={styles.source}
            href="https://github.com/solidjs/solid-start/tree/main/apps/fixtures/hackernews"
            target="_blank"
            rel="noreferrer"
          >
            Ported to sigil
          </a>
        </nav>
      </header>
      <div
        role="progressbar"
        aria-label="Loading the next page"
        aria-busy={() => (pending() ? "true" : "false")}
        class={() => (pending() ? styles.progressActive : styles.progress)}
      />
      <main>
        <Outlet />
      </main>
    </div>
  )
})

/**
 * What each route renders. The story and user pages are split into their
 * own chunks; the router fetches a chunk with the route's data, on hover.
 */
export const pages = [
  Route.page(rootRoute, Shell),
  Route.page(feedRoute, FeedPage),
  Route.page(
    storyRoute,
    Route.lazy(() => import("./pages/StoryPage.tsx")),
  ),
  Route.page(
    userRoute,
    Route.lazy(() => import("./pages/UserPage.tsx")),
  ),
] as const
