import { Cause, Effect, Option, Schema } from "effect"
import { Replay } from "sigil/replay"
import { Link, Outlet, Route, Router } from "sigil/router"
import { key } from "./keys.ts"
import { getNote, listNotes, Note } from "./api.ts"
import { Session } from "./Session.ts"
import { styles } from "./styles.ts"
import { TimeTravel } from "./TimeTravel.tsx"

/**
 * The route tree. A route with children is a layout; its page renders
 * `<Outlet/>`. Pages receive their route's typed match and live in `pages/`;
 * they are code-split with `Route.lazy`. `pages` pairs each route with what
 * it renders.
 */

export const rootRoute = Route.root({
  pendingComponent: () => <p class={styles.muted}>Loading…</p>,
  errorComponent: ({ cause, reset }) => (
    <div class={styles.error}>
      <p>
        Something failed:{" "}
        {Option.match(Cause.findErrorOption(cause), {
          onNone: () => "unexpected error",
          onSome: String,
        })}
      </p>
      <button class={styles.button} onClick={reset}>
        Retry
      </button>
    </div>
  ),
  notFoundComponent: () => <p>Nothing here.</p>,
  meta: () => ({
    title: "sigil notes",
    description: "Notes that sync across tabs and devices.",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "sigil notes",
      },
    ],
  }),
})

export const indexRoute = Route.make(rootRoute, {
  path: "/",
})

export const notesRoute = Route.make(rootRoute, {
  path: "notes",
  loader: () => listNotes({ query: "" }),
  schema: Schema.Array(Note),
  reactivityKeys: () => [key("notes")],
  meta: () => ({ breadcrumb: "Notes", title: "Notes" }),
})

export const notesIndexRoute = Route.make(notesRoute, {
  path: "/",
})

export const noteRoute = Route.make(notesRoute, {
  path: ":id",
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) =>
    getNote({ id: params.id }).pipe(
      Effect.catchTag("NoteNotFound", () =>
        Effect.fail(Route.notFound(`No note ${params.id}`)),
      ),
    ),
  schema: Note,
  reactivityKeys: ({ params }) => [key("note", params.id)],
  notFoundComponent: () => <p>That note does not exist.</p>,
  meta: ({ params, data }) => ({
    canonical: `/notes/${params.id}`,
    ...(data === undefined
      ? {}
      : {
          breadcrumb: data.title,
          title: data.title,
          description: `The note "${data.title}".`,
        }),
  }),
})

export const searchRoute = Route.make(rootRoute, {
  path: "search",
  search: {
    q: Route.withDefault(Schema.String, ""),
    page: Route.withDefault(Schema.Int, 1),
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => listNotes({ query: deps.q }),
  schema: Schema.Array(Note),
  reactivityKeys: () => [key("notes")],
  staleTime: 10_000,
  meta: () => ({ breadcrumb: "Search", title: "Search" }),
})

export const settingsRoute = Route.make(rootRoute, {
  path: "settings",
  meta: () => ({ breadcrumb: "Settings", title: "Settings" }),
})

export const chatRoute = Route.make(rootRoute, {
  path: "chat",
  meta: () => ({ breadcrumb: "Chat", title: "Chat" }),
})

export const loginRoute = Route.make(rootRoute, {
  path: "login",
  search: { redirect: Schema.optional(Schema.String) },
  meta: () => ({ title: "Sign in" }),
})

/** beforeLoad is middleware: it reads a service, and either redirects or adds `user` to the context. */
export const adminRoute = Route.make(rootRoute, {
  path: "admin",
  beforeLoad: Effect.fnUntraced(function* ({ preload }) {
    const session = yield* Session
    const user = session.user()
    if (Option.isNone(user)) {
      if (preload) return yield* Route.notFound()
      return yield* Route.redirect(loginRoute, {
        search: { redirect: "/admin" },
      })
    }
    return { user: user.value }
  }),
  meta: () => ({ breadcrumb: "Admin", title: "Admin" }),
})

const RootLayout = Effect.fnUntraced(function* () {
  const router = yield* Router
  const replay = yield* Replay
  const pending = router.pending
  return (
    <div class={styles.app}>
      <div
        role="progressbar"
        aria-label="Loading the next page"
        aria-busy={() => (pending() ? "true" : "false")}
        class={() => (pending() ? styles.progressActive : styles.progress)}
        data-active={() => (pending() ? "true" : "false")}
      />
      <header class={styles.header}>
        <strong>sigil notes</strong>
        <nav class={styles.nav}>
          <Link class={styles.link} to={indexRoute}>
            Home
          </Link>
          <Link class={styles.link} to={notesRoute}>
            Notes
          </Link>
          <Link class={styles.link} to={searchRoute} search={{ q: "s" }}>
            Search
          </Link>
          <Link class={styles.link} to={settingsRoute}>
            Settings
          </Link>
          <Link class={styles.link} to={chatRoute}>
            Chat
          </Link>
          <Link class={styles.link} to={adminRoute}>
            Admin
          </Link>
        </nav>
        <nav aria-label="Breadcrumb" class={styles.crumbs}>
          {() =>
            router
              .meta()
              .map((meta) => meta.breadcrumb)
              .filter(Boolean)
              .join(" / ")
          }
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
      <TimeTravel replay={replay} />
    </div>
  )
})

export const pages = [
  Route.page(rootRoute, RootLayout),
  Route.page(indexRoute, () => (
    <section>
      <h1>Home</h1>
      <p>
        Hover a link: its route preloads after 50 ms. Note 3 takes 1.6 s, so you
        see the old page for 1 s, then the pending state for at least 500 ms.
        Click another note meanwhile: the slow load is interrupted.
      </p>
    </section>
  )),
  Route.page(
    notesRoute,
    Route.lazy(() => import("./pages/NotesLayout.tsx")),
  ),
  Route.page(notesIndexRoute, () => <p class={styles.muted}>Pick a note.</p>),
  Route.page(
    noteRoute,
    Route.lazy(() => import("./pages/NotePage.tsx")),
  ),
  Route.page(
    searchRoute,
    Route.lazy(() => import("./pages/SearchPage.tsx")),
  ),
  Route.page(
    settingsRoute,
    Route.lazy(() => import("./pages/SettingsPage.tsx")),
  ),
  Route.page(
    chatRoute,
    Route.lazy(() => import("./pages/ChatPage.tsx")),
  ),
  Route.page(
    loginRoute,
    Route.lazy(() => import("./pages/LoginPage.tsx")),
  ),
  Route.page(
    adminRoute,
    Route.lazy(() => import("./pages/AdminPage.tsx")),
  ),
]
