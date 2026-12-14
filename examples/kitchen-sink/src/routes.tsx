import { Effect, Option, Schema } from "effect"
import { Route } from "sigil/router"
import { Activity, Api, Invoice, SortBy, User } from "./Api.ts"
import { Auth } from "./Auth.ts"
import { key } from "./keys.ts"
import { styles } from "./styles.ts"

/**
 * The route tree, as in TanStack's kitchen-sink: a dashboard with nested
 * invoices and users layouts, a guarded pathless layout, two pathless
 * layout routes, a code-split page and a login page. Routes only describe
 * URLs and loading; `pages.tsx` pairs each with what it renders.
 */

export const Spinner = () => (
  <span role="status" aria-label="Loading" class={styles.muted}>
    ⍥ Loading…
  </span>
)

export const rootRoute = Route.root({
  pendingComponent: () => (
    <p>
      <Spinner />
    </p>
  ),
  // The app's fallback: a bug (no loader here fails with a typed error; a
  // missing invoice or user is a not found).
  errorComponent: ({ reset }) => (
    <div role="alert" class={styles.error}>
      <p>Something unexpected failed.</p>
      <button class={styles.button} onClick={reset}>
        Retry
      </button>
    </div>
  ),
  notFoundComponent: () => <p role="alert">Nothing here.</p>,
  meta: () => ({ title: "Kitchen Sink" }),
})

export const indexRoute = Route.make(rootRoute, { path: "/" })

export const dashboardRoute = Route.make(rootRoute, {
  path: "dashboard",
  meta: () => ({ breadcrumb: "Dashboard" }),
})

export const dashboardIndexRoute = Route.make(dashboardRoute, {
  path: "/",
  loader: () => Api.use((api) => api.invoices),
  schema: Schema.Array(Invoice),
  reactivityKeys: () => [key("invoices")],
})

export const invoicesRoute = Route.make(dashboardRoute, {
  path: "invoices",
  loader: () => Api.use((api) => api.invoices),
  schema: Schema.Array(Invoice),
  reactivityKeys: () => [key("invoices")],
  meta: () => ({ breadcrumb: "Invoices", title: "Invoices" }),
})

export const invoicesIndexRoute = Route.make(invoicesRoute, { path: "/" })

export const invoiceRoute = Route.make(invoicesRoute, {
  path: ":invoiceId",
  params: {
    invoiceId: Schema.FiniteFromString.pipe(Schema.check(Schema.isInt())),
  },
  // Search params validated with Schema; defaults are left out of URLs.
  search: {
    showNotes: Route.withDefault(Schema.Boolean, false),
    notes: Route.withDefault(Schema.String, ""),
  },
  loader: ({ params }) =>
    Api.use((api) =>
      Effect.map(api.invoice(params.invoiceId), (invoice) => ({ invoice })),
    ).pipe(
      Effect.catchTag("InvoiceNotFound", () =>
        Effect.fail(Route.notFound(`No invoice #${params.invoiceId}`)),
      ),
    ),
  // The activity is slow: deferred, the page shows without waiting for it
  // (TanStack's `defer` + `<Await>`), and a server render streams it after
  // the page. It starts beside the loader.
  defer: ({ params }) => ({
    activity: Api.use((api) => api.activity(params.invoiceId)),
  }),
  // What the server sends the browser: the activity follows the page.
  schema: Schema.Struct({ invoice: Invoice, activity: Schema.Array(Activity) }),
  reactivityKeys: ({ params }) => [key("invoice", params.invoiceId)],
  pendingComponent: () => <Spinner />,
  notFoundComponent: () => <p role="alert">That invoice does not exist.</p>,
  meta: ({ data }) =>
    data === undefined
      ? {}
      : { breadcrumb: `#${data.invoice.id}`, title: data.invoice.title },
})

/**
 * Sort, filter and page live in the URL, and links below keep them. Only `sortBy` is a loader dep (the
 * Api sorts); the filter and the page are applied to the loaded list in the view.
 */
export const usersRoute = Route.make(dashboardRoute, {
  path: "users",
  search: {
    sortBy: Route.withDefault(SortBy, "name"),
    filterBy: Route.withDefault(Schema.String, ""),
    page: Route.withDefault(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      1,
    ),
  },
  // Kept in every link to the users pages (TanStack's retainSearchParams).
  retain: ["sortBy", "filterBy", "page"],
  loaderDeps: ({ search }) => ({ sortBy: search.sortBy }),
  loader: ({ deps }) => Api.use((api) => api.users(deps)),
  schema: Schema.Array(User),
  reactivityKeys: () => [key("users")],
  meta: () => ({ breadcrumb: "Users", title: "Users" }),
})

export const usersIndexRoute = Route.make(usersRoute, { path: "/" })

export const userRoute = Route.make(usersRoute, {
  path: "user",
  search: { userId: Route.withDefault(Schema.Int, 0) },
  loaderDeps: ({ search }) => ({ userId: search.userId }),
  loader: ({ deps }) =>
    Api.use((api) => api.user(deps.userId)).pipe(
      Effect.catchTag("UserNotFound", () =>
        Effect.fail(Route.notFound(`No user ${deps.userId}`)),
      ),
    ),
  schema: User,
  meta: ({ data }) => (data === undefined ? {} : { breadcrumb: data.name }),
})

export const expensiveRoute = Route.make(rootRoute, { path: "expensive" })

export const longRoute = Route.make(rootRoute, {
  path: "long",
  loader: () => Effect.sleep(200),
  schema: Schema.Void,
  meta: () => ({ title: "Long page" }),
})

export const loginRoute = Route.make(rootRoute, {
  path: "login",
  search: { redirect: Schema.optional(Schema.String) },
  // Who is logged in, as route context: `invalidate` after a login or logout updates it in place.
  beforeLoad: () =>
    Auth.use((auth) => Effect.succeed({ username: auth.username() })),
  meta: () => ({ title: "Login" }),
})

/** The guard: a pathless layout whose beforeLoad redirects to login or adds `username` to the context. */
export const authRoute = Route.make(rootRoute, {
  id: "auth",
  beforeLoad: Effect.fnUntraced(function* ({ preload, location }) {
    const auth = yield* Auth
    const username = auth.username()
    if (Option.isNone(username)) {
      // A hover must not redirect: a preload of a guarded page stops here.
      if (preload) return yield* Route.notFound()
      return yield* Route.redirect(loginRoute, {
        search: { redirect: location.href },
      })
    }
    return { username: username.value }
  }),
})

export const profileRoute = Route.make(authRoute, {
  path: "profile",
  meta: () => ({ title: "Profile" }),
})

export const layoutRoute = Route.make(rootRoute, { id: "pathless-layout" })
export const routeA = Route.make(layoutRoute, { path: "route-a" })
export const routeB = Route.make(layoutRoute, { path: "route-b" })
