# Router

Routes form a tree. A route with children is a **layout** and draws its child with `Outlet()`. Paths use
Effect HttpRouter syntax and are matched by its radix tree. A route only describes the URL and how to load it;
what it renders is its **page**.

```ts snippets/router.test.ts
const postsRoute = Route.make(rootRoute, {
  path: "posts",
  search: {
    page: Route.withDefault(Schema.Int, 1),
  },
  // Kept in links and navigations to the posts pages that leave it out.
  retain: ["page"],
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ deps }) =>
    Effect.succeed([`post ${deps.page}a`, `post ${deps.page}b`]),
  // Shown for a missing post, inside the posts page.
  notFoundComponent: NotFound,
})
```

- **params** and **search** are decoded field by field with Schema. `Route.withDefault(schema, value)` gives a
  search field a default: a missing or bad value reads it, and it is left out of URLs.
- An optional last path param, `path: "news/:feed?"` with `feed: Route.withDefault(schema, "top")`, reads its
  default when the URL leaves it out, and `href` leaves it out when it is the default. `href`, `navigate`
  and `Link` may leave such a param out (`newsRoute.href()`).
- **retain** names search fields kept from the URL shown: a `Link`, `navigate` or redirect to the route or one
  below it that leaves them out takes them from the current URL, so a list's page, sort or filter stay in the
  links to its rows. There is no `strip`: a value equal to its default is already left out of every URL.
  `route.href` does not read the URL shown, so it keeps nothing.
- **loaderDeps** names the search fields the loader depends on; other search changes never reload. A change
  of them reloads the data and keeps the page (and its focus); only `pendingMs` of waiting shows the pending
  component.

## Pages

`Route.page(route, (match) => view)` pairs a route with its page. The page receives the **match handle** of its
own route: `match.data()`, `match.params`, `match.search()`, `match.context()` and `match.setSearch`, all typed
by that route. `match.setSearch({ q, page: 1 }, { replace: true })` navigates to the same route with those
fields changed and the rest of the search kept. `match.project((data) => data.rows)` is the data as a read-only projection, like a machine handle's `project`:
rows matched by `id`, so a keyed `For` over them updates a changed row in place. A page cannot read another route's data: there is nothing to read it with. To give the data to
a child component, pass it as a prop.

```ts snippets/router.test.ts
  Route.page(postsRoute, (match) =>
    h.section(
      h.p(() => match.data().join(", ")),
      Outlet(),
    ),
  ),
```

A page body may be an Effect, like a component's; `Route.lazy(() => import("./PostPage.ts"))` loads a module
whose default export is the page on first use.

## Fallbacks

A route's `pendingComponent` (shown after `pendingMs` of loading), `notFoundComponent` (a `Route.notFound()`
here or below, or a URL no child matches) and the root's `errorComponent` are its **fallbacks**. The nearest
one up the tree is shown, inside the layouts above. They read services like a page: `yield* Router` for the
location, and any app service, which joins the route's services, so `Router.layer` requires it.

```ts snippets/router.test.ts
// A fallback reads services like a page: Router.layer requires Locale.
const NotFound = component(() =>
  Effect.gen(function* () {
    const locale = yield* Locale
    const router = yield* Router
    return h.p(() => `${locale.notFound}: ${router.location().pathname}`)
  }),
)
```

A root given its context type (`Route.root<{ user: … }>({ … })`) infers none of its other types, so its
fallbacks there may read the `Router` only; a child route's infer theirs.

## beforeLoad and route context

`beforeLoad` runs parent to child before the loaders. It can redirect, or extend the **route context**:

```ts snippets/router.test.ts
  beforeLoad: ({ context }) =>
    context.user === undefined
      ? Effect.fail(Route.redirect(loginRoute))
      : Effect.succeed({ reader: context.user }),
```

`Route.redirect(route, { params, search })` names where it goes like `href` does, typed by that route.

## Running it

`Router` is a service, made by the Layer `Router.layer({ root, pages })`. It requires the services of every
page, loader and fallback, a `History`: `History.layerBrowser` in an app (it removes its `popstate` listener when
its Scope closes), `History.layerMemory(url)` in tests and on the server, and Effect's `Reactivity`
(`Reactivity.layer` from `effect/reactivity`). A missing service is a type error where the app is assembled. A
route that loads data or has a fallback must have a page, at it or below it, or `Router.layer` fails: their
services would go unchecked. `RouterView()` needs `Router`. A test gives the Layer to a scene, which provides the `History`
and the `Reactivity`:

```ts snippets/router.test.ts
const locale = Layer.succeed(Locale, Locale.of({ notFound: "Missing" }))

const app = (url: string, user?: string) =>
  Scene.make(RouterView(), {
    url,
    layers: [locale, Router.layer({ root: rootRoute, pages, context: { user } })],
  })
```

## Navigating

Pages, machine tasks and components read the router with `yield* Router`. Its `navigate`, `preload`,
`invalidate` and `back` are Effects, and `navigate` takes a route, with params and search typed by it, as
`href` and `Link` do. A URL that comes from outside the app (a `redirect` search param, an agent's input) is
read with `router.parse(href)` first: the route it matches with its decoded params and search, or `None` for a
URL that is not a page of the app (another origin included).

```ts snippets/router.test.ts
        const router = yield* Router
        yield* router.navigate(postRoute, { params: { id: 3 } })
        // A URL from a search param or an agent: a route of the app, or None.
        const back = router.parse("/posts/7?page=2")
        if (Option.isSome(back))
          yield* router.navigate(back.value.route, back.value)
```

Every fiber the router starts (navigations, loaders, preloads, background revalidations) runs with those
services and belongs to its Scope: closing it stops them all, and `TestClock`, loggers and tracers apply. A
navigation is traced as `sigil.navigate`, with a `sigil.beforeLoad` and a `sigil.loader` span per route.

URLs are printed from routes, never by hand; params and search are encoded with their Schemas, so any codec
round-trips:

```ts snippets/router.test.ts
expect(postRoute.href({ params: { id: 7 }, search: { page: 1 } })).toBe(
  "/posts/7",
)
```

`Link({ to, params, search })` prints its href from the route; `params` may be an accessor and `search` a
function of the target's current search (`(search) => ({ ...search, page: 2 })`), and the href follows them.
It is `data-status="active"` on its path and the paths below (`exact` for its path only; a link with `search`
also needs those fields to match), `"pending"` while the navigation to it loads (`router.pendingLocation()`),
and `aria-current="page"` on exactly its page. The status follows the URL: when the URL changes, the links
of the page still shown lose `active` in the same frame, and a navigation with nothing to load commits in
that frame too. `aria-current` stays on the page shown until the next one replaces it.

A push goes to the top of the window, or to the element its `#hash` names. Back and forward put the window,
and each element with a `data-scroll-restoration-id`, where they were on that entry. `resetScroll: false`
(on `Link`, `navigate` and `setSearch`) keeps the window where it is, for a link that opens a panel or
changes a page of a list. `Router.layer({ defaults: { scrollRestoration: false } })` leaves scrolling to the app.

## Deferred data

A route's `defer` names loads the navigation does not wait for. It takes the loader's arguments and starts
beside the loader, so a slow part never waits for the rest. The page reads each field next to the loader's
data, as an accessor of an `AsyncResult` (`match.data().referrers()`):

```ts snippets/router.test.ts
  // Not waited for: starts beside the loader, read as an AsyncResult.
  defer: () => ({
    referrers: Effect.as(Effect.sleep(1000), ["search", "mail"]),
  })
```

A loader that fails, or a match that leaves, interrupts them. On the server, `renderPage` waits for them and
sends their values with the route's `schema`, which describes the data with each deferred field resolved, so
the browser shows them without loading. See
[router-defer.test.tsx](../../packages/sigil/test/router-defer.test.tsx).

## The head

A route's `meta: ({ params, data }) => ({ title, description, canonical, alternates, jsonLd, breadcrumb })` gives
the page's head: the deepest route that gives a field wins, and `jsonLd` adds up. `RouterView()` keeps
`document.head` in sync with it on every navigation, and the server writes it in the page; see
[Server](11-server.md#the-head).

## Failures

A `beforeLoad` or `loader` that fails with a typed error shows its page's `error`, given as the third
argument of `Route.page`. `error` is typed by the route: the failures of its loader and `beforeLoad`, and
its parents' (a route without a page passes its failure to the page below it). `reset` reruns the
navigation.

```ts snippets/router.test.ts
    {
      // `error` is the route's typed failure: here `Offline`.
      error: ({ error, reset }) =>
        h.button({ onClick: reset }, `Offline, retry in ${error.retryIn}s`),
    }
```

What no page's `error` shows goes to the root's `errorComponent`, the app's fallback, which receives the
whole `Cause` untyped: a defect (`Cause.hasDies(cause)`, a bug: a loader, `beforeLoad` or page body that
died), or a typed failure of a page without `error`. Only the root has an `errorComponent`. A layout that
keeps its pages' defects inside it wraps its `Outlet()` in `ErrorBoundary`. `Route.redirect` and
`Route.notFound` are failures too, recognised by their tag, and never reach `error`.

## Blocking a navigation

`yield* Router.block((to) => effect)` in a component body keeps the user on the page while the component is
mounted: before each navigation (links, `navigate`, `setSearch`, the browser's Back) and before any
`beforeLoad`, the Effect answers whether to stay. It may wait, so a machine decides: a dirty editor's blocker
sends `Leave`, and the user answers in its `Leaving` state (`Stay` or `Discard`). `navigate` waits for the
answer; on Back, the entry left is pushed again when the user stays. Redirects and `invalidate` are not asked.
A full example is [router-block.test.tsx](../../packages/sigil/test/router-block.test.tsx).

## Reactivity keys

Declare the app's keys once: `const key = Route.keys<{ notes: void; note: number }>()`, so a misspelt name or a
wrong id does not compile. A route's `reactivityKeys: ({ params }) => [key("note", params.id)]` names what its
loader reads. Invalidating one of them through the same `Reactivity` (`Reactivity.invalidate`, or a write wrapped
in `Reactivity.mutation`) reloads only that loader: a shown match gets its new data in place, without a remount,
and a cached one loads again on its next visit. Invalidations within `reloadDelay` (32 ms) reload each match once.
While it reloads, `match.refreshing()` is true and the old data stays; a failed reload keeps the data and sets
`match.refreshError()`. `router.refresh` reloads every keyed loader; `router.invalidate` drops everything and
reruns the whole navigation.

Defaults (intent preload after 50 ms, `pendingMs` 1000, `staleTime` 0, …) are in
[design.md](../design.md#defaults).

## Live data

When the data comes from a server that others write to, the server tells the app which keys changed: its
**live channel** (`Live.layer()`, `Live.route("/live")` from `sigil/server`) sends the keys each write
invalidated as server-sent events, and `follow("/live")` (`sigil/live`), forked in the app's Scope, invalidates
them here. The loaders that read them reload in place; a lost connection reconnects (`{ reconnect }`, a
`Schedule`) and gets what it missed, or reloads every keyed loader when the server no longer has it.

Live keys are for data pages show. Messages that go into a machine (a price feed, a chat) are a port:

| What comes                                                     | Tool          | Who writes it                                             | Example                                                                                                             |
| -------------------------------------------------------------- | ------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Server data a page shows changed: reload it                    | **Live keys** | the loaders and queries that read the keys reload         | `Live.route("/live")` on the server, `follow("/live")` in the app: a note saved elsewhere reloads `key("note", id)` |
| Messages into or out of a machine: a feed, a chat, a game move | **a port**    | a machine: its state listens and turns each into an event | `Port.serve(prices, …)` on the server, `Port.layerEventSource(prices, url)` in the app; `prices.listen(self, …)`    |

Ports over server-sent events are in [Ports](10-ports.md#over-http-server-sent-events). Server rendering and
single-flight writes are in [packages/sigil/AGENTS.md](../../packages/sigil/AGENTS.md#live-data-and-server-rendering).
