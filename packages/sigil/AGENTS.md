# sigil for agents

sigil is an Effect frontend framework: fine-grained signals (no virtual DOM), statechart machines for component
behaviour, and a typed router whose loaders and guards are Effects. This file is the whole public API in one
page. Words follow the repo's `docs/glossary.md`; the guide (`docs/guide/`) has runnable examples.

## Rules that prevent most bugs

1. **Pass accessors, not values.** A function prop or child is reactive: write `count` or `() => count() * 2`.
   `count()` in a view or a component body reads once and never updates (no error, no warning).
2. **A component runs once**, when its view is built. Put reactive reads inside functions in the markup, in
   `computed`, or in `watch`.
3. **`use*` functions only work while a view is built** (component body), not in handlers or after an `await`.
4. **A page reads its own route through the match it receives**: `Route.page(noteRoute, (match) => …)`. There
   is no way to read another route's data; pass the match (or its data) to child components as a prop.
5. **Async work is an Effect** yielded in a component body (`resource`, `action`, `useMachine`, `sse`,
   `fromStream`, `Effect.forkScoped`), a loader or a machine state; it stops when the component is removed.
6. **Services are checked by the compiler.** A component body that is an Effect reads a service with
   `yield* Tag`; the view's type `View<Tag, R>` carries it, and `render`, `renderTree`, `renderToString` and
   `Router.make` (for pages and loaders) require it. Provide one Layer to the Effect that runs them, or give a
   subtree a service with `provideService(view, Tag, service)`. The router is the `Router` service:
   `yield* Router`. `renderUnsafe` / `renderTreeUnsafe` take only views that need no service, and JSX only
   service-free components: build those that need services with `h`, or pass the service as a prop.
7. **A body that fails renders the nearest `ErrorBoundary`** (a route's `errorComponent` for its page); with
   none, it renders nothing and logs `sigil: component "Name" failed`.
8. **Print URLs from routes** (`noteRoute.href({ params: { id: 1 } })`, `Link to={noteRoute}`), never by hand.
9. Component behaviour (open/close, focus, keys) goes in a machine with `connect`; markup spreads the parts with
   `bind`.

## Imports

| Module          | Exports                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sigil/signal`  | `signal`, `computed`, `watch`, `batch`, `untrack`, `owner`, `onCleanup`, `getOwner`, `runWithOwner`, `selector`; Effects for a component body: `resource`, `action` (`mode`: `"queue"` by default, `"switch"`, `"concurrent"`; type `ActionMode`), `fromStream`; `optimistic`                                                                                                  |
| `sigil/render`  | `view`, `component`, `element`, `nodes`, `isView`, `Show`, `For`, `mount`, `mountUnsafe`, `makeRuntime`, `withHost`, `provideService`, `ErrorBoundary`; types `View<Tag, R>`, `ServicesOf`, `ServiceFreeChild`                                                                                                                                                                 |
| `sigil/dom`     | everything in `sigil/render`, plus `h`, `render`, `renderUnsafe`, `hydrate` (adopts `renderToString` HTML), `domHost`                                                                                                                                                                                                                                                          |
| `sigil/tree`    | `treeHost`, `renderTree`, `renderTreeUnsafe`, `renderToString` (an Effect), `toHtml`, `textOf`, `findAll`, `makeElement`, `makeRoot`                                                                                                                                                                                                                                           |
| `sigil/router`  | `Route` (`root`, `make`, `page`, `lazy`, `keys`, `redirect`, `notFound`, `Redirect`, `NotFound`, `printHref`, `parseSearchValue`, `stringifySearchValue`), `Router` (a service: `make`, `layer`, `defaults`, `readState`), `RouterState`, `History` (a service: `layerBrowser`, `layerMemory`), `RouterView`, `Outlet`, `Link`; types `MatchHandle`, `RouterShape`, `Location` |
| `sigil/machine` | `useMachine`, `anatomy`, `Elements`, `makeElements`                                                                                                                                                                                                                                                                                                                            |
| `sigil/query`   | `Query` (`make`: `get` for loaders, `use` for component bodies), `QueryClient` (a service: `layer`)                                                                                                                                                                                                                                                                            |
| `sigil/live`    | `follow` (the browser side of the live channel), `Invalidation`, `origin`, `originHeader`                                                                                                                                                                                                                                                                                      |
| `sigil/server`  | `renderPage`, `stateScript`, `singleFlight`, `Live` (`layer`, `route`, `withOrigin`), `LiveOrigin`, `CapturedKeys`                                                                                                                                                                                                                                                             |
| `sigil/sse`     | `events` (a Stream), `sse` (a signal of `AsyncResult`)                                                                                                                                                                                                                                                                                                                         |
| `@sigil/kit`    | `Dialog`, `Tabs`: each has `machine`, `setup`, `connect`, `parts`, its state/event Schemas and options service                                                                                                                                                                                                                                                                 |
| `@sigil/jsx`    | optional JSX runtime (`jsxImportSource: "@sigil/jsx"`); same views, but children are not typed                                                                                                                                                                                                                                                                                 |
| `@sigil/vite`   | `sigil()`: the Vite plugin every app needs (JSX, one copy of `effect`, tree-shaking)                                                                                                                                                                                                                                                                                           |

## A routed page with loader data and a dialog

```tsx
// routes.ts: routes describe URLs and loading, not what they render
export const rootRoute = Route.root({
  errorComponent: ({ cause, reset }) => (
    <button onClick={reset}>{Cause.pretty(cause)}</button>
  ),
})
export const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.NumberFromString },
  loader: ({ params }) => Notes.use((notes) => notes.get(params.id)),
})

// NotePage.tsx: the page receives its route's match (data, params, search, context, setSearch)
export default (note: Route.MatchHandle<typeof noteRoute>) =>
  Effect.gen(function* () {
    const setup = Dialog.setup({ modal: true })
    const dialog = Dialog.connect(
      yield* useMachine(Dialog.machine, setup),
      setup,
    )
    return (
      <section>
        <h1>{() => note.data().title}</h1>
        <button bind={dialog.trigger}>Open</button>
        <div bind={dialog.content}>
          <h2 bind={dialog.title}>{() => note.data().title}</h2>
          <button bind={dialog.closeTrigger}>Close</button>
        </div>
      </section>
    )
  })

// main.tsx
const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(
    Router.layer({
      root: rootRoute,
      pages: [
        Route.page(rootRoute, () => (
          <main>
            <Link to={noteRoute} params={{ id: 1 }}>
              Note 1
            </Link>
            <Outlet />
          </main>
        )),
        Route.page(
          noteRoute,
          Route.lazy(() => import("./NotePage.tsx")),
        ),
      ],
    }), // requires Notes (the loader) and a History
  ),
  Layer.provide([History.layerBrowser, Notes.layer]),
  Layer.provide(Reactivity.layer), // the router and Notes share it
)
Layer.launch(App).pipe(Effect.runFork)
```

## Route options

`path`, `params` and `search` (Schema fields; a search field with a default is left out of URLs), `loaderDeps`,
`beforeLoad` (redirect with `Route.redirect(href)`, `Route.notFound()`, or return route context), `loader`,
`schema` (the data's Schema, for server rendering), `reactivityKeys` (`({ params, deps }) => [key("note", 1)]`: invalidating a key with Effect's `Reactivity` reloads
that loader in place; an SSE carrying keys piped into `Reactivity.invalidate` gives live queries),
`pendingComponent`, `errorComponent`, `notFoundComponent`, `meta` (`title`, `breadcrumb`),
`staleTime`, `preloadStaleTime`, `gcTime`, `pendingMs`, `pendingMinMs`. The router (`yield* Router`) has
`location`, `matches`, `pending`, `meta`, `preload`; the Effects `navigate`, `invalidate`, `back` and
`settled`. Loader results are kept in a `Cache` keyed by match id. `Router.make` needs a `Reactivity`
(`Reactivity.layer` from `effect/reactivity`), shared with the services whose writes invalidate keys.

## Live data and server rendering

- **Keys**: `const key = Route.keys<{ notes: void; note: number }>()`; a route's `reactivityKeys: ({ params }) => [key("note", params.id)]`;
  a write is `reactivity.mutation([key("notes")], write)`. Invalidations within `reloadDelay` (32 ms) reload each
  match once; the page keeps its data while it reloads (`match.refreshing()`), and a failed reload keeps it too
  (`match.refreshError()`). `router.refresh` reloads every keyed loader.
- **Shared data**: `Query.make({ name, lookup, keys })`; a loader returns `query.get(arg)`, a component
  `yield* query.use(arg)`: one cache (`QueryClient.layer`), one lookup, both reload on the same keys.
- **Optimistic**: `const list = optimistic(source)`, read `list.value`, and inside the write's `Effect.scoped`
  `yield* list.apply(update)`: dropped if the write fails, kept until the source changes if it succeeds.
- **Server**: give routes a `schema` for their data. `renderPage(href, { root, pages })` returns `status` (302 /
  404 / 500), `location`, `html`, `title`, `state`; embed `stateScript(state)`. In the browser,
  `Router.make({ ..., state: Router.readState() })` runs no loader for that page and `hydrate(RouterView(), el)`
  adopts the HTML.
- **Live channel**: `Live.layer()` on the server provides the `Reactivity` whose invalidations go to browsers;
  `Live.route("/live")` serves them. In the browser, `follow("/live", { lastEventId: state.live })` forked in
  the app's Scope; a lost connection replays what it missed, or reloads everything after `reset`.
- **Single flight**: `singleFlight(write, { root, pages, href })` returns the write's value and the new data of
  the loaders it invalidated; the browser calls `router.apply(state)` and sends `originHeader: origin` so the
  live echo is skipped.

## Errors and their fix

| Message starts with                                                                 | Fix                                                                                                     |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `Link needs a Router` (or `Outlet`)                                                 | render inside `RouterView()`, or `provideService(view, Router, router)`                                 |
| tsc: `Effect<…, never, Notes>` is not assignable / missing `Notes`                  | provide its Layer to the Effect that calls `render` or `Router.make`                                    |
| tsc: `needs \`render\` (a scoped Effect) to provide`                                | the view needs services: use `render` (or `renderTree`) instead of the `Unsafe` form                    |
| `sigil: component "Name" failed` in the log                                         | its body failed or waited: read the cause; load data with `resource`                                    |
| `Router.make: route "/x" loads data but neither it nor a route below it has a page` | add `Route.page(route, …)` for it or a child                                                            |
| `a View was built outside of a renderer`                                            | build views inside `render`/`mount`, not at module top level                                            |
| `sigil: hydration mismatch` in the log                                              | the browser built another view than the server (other data or signals): render both from the same state |
| `sigil navigation failed` in the console                                            | a loader, `beforeLoad` or component threw; read the cause below it                                      |

## Testing

- Signals and owners run without a DOM: `owner((dispose) => …)`, then assert values.
- Machines: `simulate(machine, events)` from `effect-machine` runs transitions only.
- Views without a DOM: `yield* renderTree(view)` / `yield* renderToString(view)` (or `renderTreeUnsafe` for a
  view that needs no service) and `textOf`, `findAll`.
- The router runs anywhere with `History.layerMemory(url)`; `yield* router.settled` waits for loaders. Loaders are
  Effects, so `TestClock` drives their delays under `@effect/vitest`.
