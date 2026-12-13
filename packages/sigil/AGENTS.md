# sigil for agents

sigil is an Effect frontend framework: fine-grained updates (no virtual DOM), statechart machines that are the
only writers of app state, and a typed router whose loaders and guards are Effects. This file is the whole public API in one
page. Words follow the repo's `docs/glossary.md`; the guide (`docs/guide/`) has runnable examples.

## Rules that prevent most bugs

1. **Pass accessors, not values.** A function prop or child is reactive: write `count` or `() => count() * 2`.
   `count()` in a view or a component body reads once and never updates (no error, no warning).
   A `class` takes a list too: `class: [styles.num, () => up() && styles.up]` (falsy entries dropped, each
   accessor its own binding).
2. **State changes only through machine events.** App state lives in a machine (`yield* useMachine(machine)`);
   a handler sends an event through the handle's sender for it (`handle.send.Save()`, with fields
   `handle.send.Typed({ name })`, typed by the event Schema; tags starting with `$` get none) and a transition
   makes the next state. Every machine has a `name` (required: the event log, the replay, element ids and
   WebMCP tool names use it). There are two ways to write a machine. One value, with or without the work that
   submits it, is `valueMachine({ name, schema, initial, events?, on?, task? })`: `schema` is the value's Schema,
   `events` each event's fields (`{}` for none), and `on` how each changes the value, purely:
   `events: { Toggle: {}, Typed: { name: Schema.String } }`,
   `on: { Toggle: (open) => !open, Typed: (_, { name }) => name }`. `on` names exactly the declared events, and
   any event name is free; `machine.Event.Typed({ name })` makes one (for tests). Its handle adds `value` (an
   accessor), and its `select` and `project` read the value, not the state: `form.select((v) => v.count)`.
   Without `task` the state is always `{ _tag: "Idle", value }`. `task` is one piece of work on the value:
   `input` (the Schema of what `handle.run` takes; a struct, so the call names it), `success`, `error`, and
   `run: ({ value, input }) => effect`. With it the state is `Idle` → `Running` (`input`) → `Done` (`result`) /
   `Failed` (`error`), each holding `value`: `handle.run({ redirectUri })` starts the work on the value and the
   input read at the click (`handle.run()` without `input`), events and `run` are ignored while `Running`, an
   event after `Done` / `Failed` goes back to `Idle`, and so does `handle.reset()`; `handle.running`,
   `handle.result` and `handle.error` are accessors. A machine that is only its task has no `schema` or
   `initial`. States that carry different data (a dialog, a wizard, a connection that retries) get a
   statechart: `Machine.make({ name, state, event, initial })` with `State({ … })` and `Event({ … })` from
   `sigil/machine`, then `.on(states, event, handler)`, `.when` (guarded), `.reenter`, `.onAny`,
   `.immediate`, `.spawn` / `.task` / `.timeout` (state work), `.background`, `.postpone`, `.final`.
   Views read it with `handle.select((state) => state.count)` (notifies only when the value changes) or
   `handle.project((state) => state.rows)` (a read-only tree: a property read subscribes to that property
   alone; arrays matched by `id`). A projection's properties are `readonly`, and writing one throws.
   `handle.can.Save()` is an accessor: whether the current state takes that event (its guard included), so
   `disabled={() => !form.can.Save()}`. Async work the user causes is a state's `.task`: leaving the state
   interrupts it; a `Saving` state without a `Save` transition ignores a double click; "pending" is
   `handle.matches("Saving")`; an item shown before its write finishes is state the failure event's
   transition drops. A machine a service owns (who is signed in) runs with `yield* Actor.make(machine)` in
   its Layer: the same handle, owned by the Layer's Scope, and recorded like a component's.
3. **A component runs once**, when its view is built. Put reactive reads inside functions in the markup, in
   `computed`, or in `watch`.
   To show one thing per state, `Match(handle, { Offline: () => "offline", Retrying: (state) => h.span(() => state().attempt) })`
   switches over the state's tag: every tag needs a case, and a case is built once per entry into its tag.
4. **`use*` functions only work while a view is built** (component body), not in handlers or after an `await`.
5. **A page reads its own route through the match it receives**: `Route.page(noteRoute, (match) => …)`. There
   is no way to read another route's data; pass the match (or its data) to child components as a prop.
6. **Async work is an Effect** yielded in a component body (`query.use`, `useMachine`, `sse`, `fromStream`,
   `Effect.forkScoped`), a loader or a machine state; it stops when the component is removed or the state is left.
   An `on*` handler is a plain function that sends events and returns nothing: an Effect, or a function
   returning one, is a type error. Work a click causes is the `.task` of the state its event leads to; an
   Effect that is not app state (a navigation, a replay step) runs with a runner the body takes,
   `const run = yield* FiberSet.makeRuntime()`, then `onClick={() => void run(router.navigate(homeRoute))}`.
7. **Services are checked by the compiler.** A component body that is an Effect reads a service with
   `yield* Tag`; the view's type `View<Tag, E, R>` carries it in `R`, and `render`, `renderTree`, `renderToString` and
   `Router.layer` (for pages and loaders) require it. Provide one Layer to the Effect that runs them, or give a
   subtree a service with `provideService(view, Tag, service)`. The router is the `Router` service:
   `yield* Router`. `renderUnsafe` / `renderTreeUnsafe` take only views that need no service, and JSX only
   service-free components as tags (a tag's type is always `JSX.Element`, which cannot carry a service): build
   those that need services with `h`, pass them as `{expressions}` to the parent that provides it, or pass the
   value as a prop.
8. **Typed failures are checked by the compiler.** A body's typed errors are the view's `E` (`View<Tag, E, R>`, in `Effect<A, E, R>` order,
   collected by `h`, `For`, `Show`: `ErrorsOf`); `render`, `renderTree`, `renderToString`, `hydrate`, pages
   and JSX take only views whose `E` is `never`. `recover(view, (error) => fallback)` replaces `view` with the
   fallback when a body inside fails, and removes `E`. A body that dies renders the nearest
   `ErrorBoundary(view, ({ cause, reset }) => fallback)` (`reset` builds `view` again; a route's
   `errorComponent` is its page's and gets the same props, its `reset` reruns the navigation); with none, it renders nothing and logs `[SIGIL_COMPONENT_FAILED]`
   with the component's name (its `tag` or function name) and where it was declared: `in: component Greeting (App.ts:12)`,
   or `in: component App.ts:12` for an arrow.
9. **URLs come from routes** (`noteRoute.href({ params: { id: 1 } })`, `Link to={noteRoute}`,
   `router.navigate(noteRoute, { params: { id: 1 } })`, `Route.redirect(loginRoute, { search })`), never by
   hand. A URL from outside the app (a search param, an agent) is read with `router.parse(href)`: the route
   it matches with decoded params and search, or `None`.
10. **Compound components are typed.** `component({ tag: "Avatar", inside: "AvatarGroup" }, fn)` makes a
    member: its view fits only in children typed `Members<"AvatarGroup">`, not in an element, a page or a
    renderer. The parent, `component({ tag: "AvatarGroup" }, fn)` with a `children: Members<"AvatarGroup">`
    prop, takes nothing else and places them with `members("AvatarGroup", props.children)`. In JSX pass a
    member as an expression (`{Avatar({ name })}`), not as a tag.
    **Context is a service a parent provides to its members**, checked by the compiler (no runtime throw).
    The parent declares what its members may need, `children: Members<"Tabs", "Tab", never, TabsContext>`
    (name, typed errors, services), and provides it:
    `members("Tabs", props.children, Context.make(TabsContext, { selected: handle.value, select }))`.
    The members and everything inside them read it with `yield* TabsContext`, and it leaves the parent's `R`. A member that reads it fits only in a
    parent whose `Members` allows it; a parent that allows it without providing it needs it itself (`render`
    refuses). The nearest provider wins. Share state as accessors or a machine's senders, not values.
11. Component behaviour (open/close, focus, keys) goes in a machine with `connect`; markup spreads the parts with
    `bind`. A kit component is one call in a body: `const dialog = yield* Dialog.use({ modal: true })`. `connect` returns bindings (`role`, `expanded`, `onPress`, `onKey`, …), which each host normalizes
    to its props; the machine reaches the platform only through `HostEffects`, so it runs on every host.

## Imports

| Module              | Exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sigil/signal`      | read-only inputs: `computed`, `watch`, `untrack`, `selector`, `owner`, `onCleanup`, `getOwner`, `runWithOwner`; type `Accessor`; an Effect for a component body: `fromStream`. No writable value: app state is a machine's                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `sigil/render`      | `view`, `component`, `element`, `nodes`, `isView`, `Show`, `For`, `Match` (`Match(handle, { Tag: (state) => view })`: one case per state tag, exhaustive), `mount`, `mountUnsafe`, `makeRuntime`, `withHost`, `provideService`, `ErrorBoundary`, `recover`, `members`, `HostEffects` (the host's platform work machines read: `focus`, `focused`, `shown`, `trapFocus`, `restoreFocus`, `keys` (its handler returns whether it handled the key, and the host then cancels its default), `outsidePress`, `lockScroll`), `inertEffects`; types `View<Tag, E, R>`, `ServicesOf`, `ErrorsOf`, `ErrorProps`, `ServiceFreeChild`, `Inside`, `Members`, `MatchCases`, `ComponentOptions`, `Binding` (a part's renderer-neutral props), `ClassList`, `ClassName`, `KeyPress`, `Role`, `HostEffectsShape`                                                                                                                                                                                                                                                                                                                                                                              |
| `sigil/dom`         | everything in `sigil/render`, plus `h`, `render`, `renderUnsafe`, `hydrate` (adopts `renderToString` HTML), `start` (`start(el)`: in a page `renderDocument` sent, settles the router on its state and hydrates `RouterView()`; elsewhere renders it), `domHost`, `normalize` (a binding as web props), `domEffects` (the browser's `HostEffects`), `keyPress`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sigil/tree`        | `treeHost`, `renderTree`, `renderTreeUnsafe`, `renderToString` (an Effect), `toHtml`, `textOf`, `findAll`, `makeElement`, `makeRoot`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `sigil/router`      | `Route` (`root`, `make`, `page`, `lazy`, `keys`, `withDefault`, `defer`, `redirect`, `notFound`, `Redirect`, `NotFound`; types `MatchHandle`, `Parsed`), `Router` (a service: `layer`, `block`), `RouterState`, `History` (a service: `layerBrowser`, `layerMemory`), `RouterView`, `Outlet`, `Link`; types `RouterShape`, `RouterOptions`, `Defaults`, `Location`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `sigil/machine`     | `Machine` (`make`; the builder: `on`, `when`, `reenter`, `reenterWhen`, `onAny`, `immediate`, `spawn`, `task`, `timeout`, `background`, `postpone`, `final`), `State`, `Event` (Schema tagged unions with a constructor per variant), `Actor` (`make`: a machine run by a Scope, outside a component), `useMachine` (`Actor.make` in a component body; returns a `MachineHandle`: `state`, `select`, `project`, `send` (the senders), `can`, `matches`, `elements`; for a value machine `select` / `project` read the value, and it adds `value`, and with `task`: `run`, `running`, `result`, `error`, `reset`), `simulate` (`simulate(machine, events, { input } \| { from })`: transitions only), `valueMachine`, `makeSenders` (an adapter's senders), `anatomy`, `Elements`, `makeElements`; types `MachineHandle`, `HandleOf`, `Handle`, `Can`, `Readers`, `Senders`, `EventFields`, `Tagged`, `Variant`, `Variants`, `Projected`, `KeyOf`, `UseMachineOptions`, `ValueMachine`, `ValueOptions`, `ValueEvents`, `ValueHandlers`, `ValueEvent`, `ValueTask`, `TaskContext`, `TaskEvent`, `ValueState`, `ValueIdle`, `ValueHandle`, `WorkingValueHandle`, `ValueHandleOf` |
| `sigil/query`       | `Query` (`make`: `get` for loaders, `use` for component bodies), `QueryClient` (a service: `layer`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `sigil/live`        | `follow` (the browser side of the live channel), `Invalidation`, `origin`, `originHeader`, `layerCrossTab` (a `Reactivity` shared by the app's tabs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `sigil/fn`          | `ServerFn` (`make`: a server function, `ServerFn.make(name, { payload, success, error })`, called as `fn(input)`, with `fn.form(send)` and `fn.implement(handler)`; `layerClient`: the browser calls it over Effect RPC), `ServerFns` (the service calls go through), `ServerFnError`; types `ServerFn`, `AnyServerFn`, `FormProps`, `Implementation`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `sigil/server`      | `renderDocument` (a page request's response), `renderPage`, `stateScript`, `singleFlight`, `serverFns` (the handlers and routes of server functions), `Live` (`layer`, `route`, `withOrigin`), `LiveOrigin`, `CapturedKeys`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `sigil/diagnostics` | each code (`SIGIL_NO_ROUTER`, …), `report`, `SigilError`, `diagnose`; type `Diagnostic`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sigil/outbox`      | `Outbox` (`make`: writes saved first, sent in order, retried while `Online` says offline); types `DeadLetter`, `Entry`, `OutboxOptions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sigil/online`      | `Online` (a `Context.Reference`: the device's connectivity, `wait` and `reconnects`; the browser's by default), read by `Outbox` and `QueryClient`; type `Connectivity`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sigil/log`         | `EventLog` (a service: `layer`; `entries`, `subscribe`), `note`; types `Entry`, `Kind`, `Json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sigil/devtools`    | `Devtools` (`layer`: the log intake and an MCP server on the app's `HttpRouter`; `layerClient`: the browser side, posting the log and applying travel requests); types `Devtools.Options`, `Devtools.ClientOptions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `sigil/replay`      | `Replay` (a service: `layer`; `goTo`, `back`, `forward`, `resume`, `recording`, `load`, `at`, `steps`), the Schema `Recording`; type `ReplayShape`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `sigil/port`        | `Port` (`make`, `app`, `layerSocket`, `layerEventSource`, `serve`, `Status`); types `Port`, `PortHandle`, `Connected`, `Handles`, `Listener`, `AnyPort`, `Status`, `ReconnectOptions`, `EventSourceOptions`, `ServeOptions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `sigil/webmcp`      | `WebMcp` (`layer`, `layerFor(modelContext)`); types `WebMcp.ToolsOptions`, `WebMcp.ModelContext`, `WebMcp.ModelContextTool`, `WebMcp.ToolResult`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `sigil/test`        | `Scene` (`make`: a scene, the app in happy-dom driven as a user drives it; `renderPage`: a server render under the `TestClock`), the locators `role`, `label`, `text`, `SceneError`, `check` (a property check of a machine); types `SceneShape`, `Expectation`, `Step`, `StepOptions`, `StepResult`, `ServerOptions`, `Options`, `Provided`, `Locator`, `RoleOptions`, `TextMatch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `@sigil/kit`        | `Dialog`, `Tabs`: each has `use` (`yield* Dialog.use(input, { id, tools })` in a component body: the API, one binding per part, and `handle`), and for adapters `machine`, `setup`, `connect` (`connect(handle, setup)`), `parts`, its state/event Schemas and options service                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `@sigil/jsx`        | optional JSX runtime (`jsxImportSource: "@sigil/jsx"`); same views; element content models are not typed, compound components are (members as `{expressions}`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `@sigil/vite`       | `sigil` (`sigil({ style: css, server: "./src/server.ts" })`): the Vite plugin every app needs (JSX, one copy of `effect`, tree-shaking); with `server`, the app's server entry (`export default` a Layer of `HttpRouter` routes) answers page requests in `vite dev` and `vite preview`, and `vite build` writes `dist/client` and `dist/server/index.js` (`node dist/server/index.js` serves the app; `PORT`, 3000); `virtual:sigil/template` is `index.html` with its asset tags; with `style`, the app's css instance, it compiles each static `css.class` call to atomic CSS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `@sigil/style`      | the design system (yumcss): `define`, `presetConditions`, `createCss` (`createCss(preset)` is the css instance: `css.class(...)` returns a class string); types `Preset`, `Css`, `WebStyle`, `PortableStyle`. `/terminal`: `terminalStyle` (`terminalStyle(preset, { colors, conditions })` returns `{ box, text }`, `@sigil/terminal` props; types `TerminalStyle`, `TerminalStyleOptions`, `PaletteColor`). `/native`: `nativeStyle` (`nativeStyle(preset, { conditions })`, React Native style objects; types `NativeStyle`, `NativeStyleOptions`). `/canvas`: `canvasStyle` (`canvasStyle(preset, { conditions })` returns `{ paint, box, text }`: yumcss's canvas paint format, boxes and text runs), `drawCanvas(context, node, at)` (paints them on a 2D context, returns the rect), `canvas2d` (the yumcss canvas adapter that refuses what it cannot draw); types `CanvasStyle`, `CanvasStyleOptions`, `CanvasBoxStyle`, `CanvasTextStyle` (what the painter draws: anything else is a type error), `CanvasNode`, `CanvasRect`, `Canvas2D`, `CanvasPaintStyle`; styles only, no canvas view host.                                                                    |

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
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) => Notes.use((notes) => notes.get(params.id)),
})

// NotePage.tsx: the page receives its route's match (data, params, search, context,
// setSearch({ field }): the fields to change, the rest kept; project(f?): the data as a read-only
// projection, rows matched by id, for a keyed For over loader rows)
export default (note: Route.MatchHandle<typeof noteRoute>) =>
  Effect.gen(function* () {
    const dialog = yield* Dialog.use({ modal: true }) // its parts, open, setOpen and its actor's handle
    return (
      <section>
        <h1>{() => note.data().title}</h1>
        <button bind={dialog.trigger}>{() => (dialog.open() ? "Close" : "Open")}</button>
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
Layer.launch(App).pipe(BrowserRuntime.runMain) // from @effect/platform-browser: reports defects, stops on unload
```

## Route options

`path`, `params` and `search` (Schema fields; `Route.withDefault(Schema.Int, 1)` is a search field with a
default, read when the value is missing or bad and left out of URLs; an optional last path param `:feed?`
takes one too, and `href`, `navigate` and `Link` may leave it out), `loaderDeps`,
`beforeLoad` (gets `params`, `search`, `context`, `preload` and `location`; redirect with `Route.redirect(route, { params, search })`, `Route.notFound()`, or return route context), `loader`,
`schema` (the data's Schema, for server rendering; deferred fields resolved), a loader field `Route.defer(effect)`
(not waited for: the page reads it as an accessor of `AsyncResult`; `renderPage` waits for it), `reactivityKeys` (`({ params, deps }) => [key("note", 1)]`: invalidating a key with Effect's `Reactivity` reloads
that loader in place; an SSE carrying keys piped into `Reactivity.invalidate` gives live queries),
`pendingComponent`, `errorComponent`, `notFoundComponent` (their only service may be `Router`, e.g. to show
the missing path), `meta` (`title`, `breadcrumb`),
`staleTime`, `preloadStaleTime`, `gcTime`, `pendingMs`, `pendingMinMs`. The router (`yield* Router`) has the
accessors `location`, `matches`, `pending`, `pendingLocation`, `notFound`, `meta`; `parse(href)`; the Effects `navigate(route, {
params, search, hash, replace })`, `preload(route, …)`, `cancelPreload(route, …)`, `invalidate`, `refresh`,
`back` and `settled`. `yield* Router.block((to) => Effect<boolean>)` in a component body asks before every
navigation while it is mounted (links, `navigate`, `setSearch`, Back; before `beforeLoad`): `true` stays. It
may wait for a machine's answer (a `Leaving` state with `Stay` / `Discard`); `navigate` waits for it, and on
Back the left entry is pushed again. Router options (`Router.layer({ root, pages, context, defaults, state })`) set
`defaults` (`preload`, `preloadDelay`, `staleTime`, …). `Link` takes `to`, `params` (or an accessor),
`search` (fields, or a function of the target's current search: `(s) => ({ ...s, page: 2 })`), `hash`,
`preload`, `exact`; it is `data-status="active"` on its path and below (`exact`: its path only; with `search`,
those fields must match too), `"pending"` while the navigation to it loads, and `aria-current="page"` on
exactly its page. `router.invalidate` keeps the shown matches, so a page body that read a service once does
not see new values: read what changes from `match.data()` or `match.context()`. Loader results are kept in a `Cache` keyed by match
id. `Router.layer` needs a `Reactivity`
(`Reactivity.layer` from `effect/reactivity`), shared with the services whose writes invalidate keys.

## Live data and server rendering

- **Keys**: `const key = Route.keys<{ notes: void; note: number }>()`; a route's `reactivityKeys: ({ params }) => [key("note", params.id)]`;
  a write is `reactivity.mutation([key("notes")], write)`. Invalidations within `reloadDelay` (32 ms) reload each
  match once; the page keeps its data while it reloads (`match.refreshing()`), and a failed reload keeps it too
  (`match.refreshError()`). `router.refresh` reloads every keyed loader.
- **Shared data**: `Query.make({ name, arg, lookup, keys, retry })` (`arg` is the argument's Schema: results
  are cached by its encoding; shown results look up again on tab focus when stale, and on each of `Online`'s
  `reconnects`); a loader returns `query.get(arg)`, a component `yield* query.use(arg)` (the one way to load data in a
  component: a new argument keeps the previous result shown, `waiting`, until its own settles): one cache
  (`QueryClient.layer`), one lookup, both reload on the same keys.
- **Optimistic**: an item shown before its write finishes is machine state: the `Adding` state holds it, its
  `.task` runs the write and sends `Added` or `Failed` (`onFailure`), and `Failed`'s transition drops it.
- **Server**: give routes a `schema` for their data (a route that loads without one logs `SIGIL_DATA_NOT_SENT`).
  `renderDocument(href, { root, pages, template })` is the response to a page request: the page's HTML at the
  template's `<!--app-->` marker, its state before `</body>`, its escaped title, a 302 for a redirect, the
  not-found page with a 404. In the browser, `start(document.getElementById("app")!)` (with `Router.layer`) runs
  no loader for that page and hydrates `RouterView()`, the view the server drew. `renderPage(href, { root, pages })`
  is the same render as data (`status`, `location`, `html`, `title`, `state`; `stateScript(state)`). A raw HTML
  prop, `innerHTML`, is set by the DOM, printed as is by the server, and adopted without comparing.
- **Server functions**: `const addNote = ServerFn.make("addNote", { payload: { title: Schema.String }, success: Note, error })`
  in a module both sides import. On the server, `serverFns([addNote.implement(({ title }) => …)], { root, pages })`
  (needs `HttpRouter` and `Live`) runs them, also for loaders during a server render, and serves them; in the
  browser, `ServerFn.layerClient` (needs an `HttpClient`). `addNote({ title })` is an Effect that fails with the
  `error` Schema's type or `ServerFnError`: a loader returns it, a machine's task runs it. Called from a page, the
  answer carries the new data of the page's loaders whose keys the write invalidated (single flight). A form:
  `h.form({ ...addNote.form((input) => add.run(input)) }, h.input({ name: "title" }), …)` posts its fields to
  `/_sigil/fn/addNote` without JavaScript (decoded with `payload`, then a 303 back), and with JavaScript gives
  the decoded fields to the machine instead.
- **Live channel**: `Live.layer()` on the server provides the `Reactivity` whose invalidations go to browsers;
  `Live.route("/live")` serves them. In the browser, `follow("/live", { lastEventId: state.live })` forked in
  the app's Scope; a lost connection reconnects (`{ reconnect }`, a `Schedule`) and replays what it missed, or
  reloads everything after `reset`. Live keys are for data pages show; messages for a machine go through a port
  (`Port.layerEventSource`, below).
- **Single flight**: `singleFlight(write, { root, pages, href })` returns the write's value and the new data of
  the loaders it invalidated; the browser calls `router.apply(state)` and sends `originHeader: origin` so the
  live echo is skipped.
- **Tabs**: provide `layerCrossTab()` instead of `Reactivity.layer`: a key one tab invalidates is invalidated in
  every tab of the app (`BroadcastChannel`), so a write in one tab reloads what the others show.
- **Outbox**: `const notes = yield* Outbox.make({ name, item, send, isRefused, retry })` (needs a `KeyValueStore`
  and a Scope); `notes.add(item)` saves the write with a new idempotency key, then the sender sends saved writes
  one at a time, in order, waiting while `Online` (`sigil/online`, shared with queries) says offline and retrying network failures. A write left by a
  closed tab is sent next session with the same key. A refused write goes to `notes.dead` (warns
  `SIGIL_DEAD_LETTER`): `notes.retry(id)` or `notes.discard(id)`; `notes.pending` lists the unconfirmed ones.
  One tab sends per name (`navigator.locks`).

## Cancellation

Async work stops when what started it goes away, down to the server:

- A component's `Effect.forkScoped` and `useMachine` (with its state's `.task`) are interrupted when
  the component is removed; a `.task` also when its state is left.
- A `query` lookup belongs to its readers: components that `use` the argument and loaders waiting on `get`.
  When the last one leaves while it is on its way, it is interrupted; a reader still there keeps it running,
  and a settled result stays cached until `gcTime`.
- A navigation away interrupts the loaders of the matches it leaves, and their background reloads (a reload
  stopped this way drops its cached result).
- An interrupted `HttpClient` request aborts its `fetch`; an Effect HTTP server interrupts the handler's fiber
  when the client disconnects. `HttpRouter` routes are interruptible (unless added with
  `uninterruptible: true`); an effect served without `HttpRouter` needs `Effect.interruptible`. `renderPage`,
  `singleFlight` and `Live.route` run in the handler's fiber, so they stop with it.

## Event log and devtools

- **Event log**: provide `EventLog.layer({ capacity })` (1000) and sigil records, in order, each navigation
  (`navigate` start and commit with `href` and `status`), loader (`loader`: route id, match id, `ms`, `outcome`),
  keyed reload (`reload`), invalidation from the live channel (`invalidate`), port message (`port`), actor start and stop
  (`useMachine` and `Actor.make`; `actor`: `actor` id `<machine name>#<n>`, `phase`, the Schema-encoded `state`), transition
  (`transition`: `actor`, `from`, `to`, `event`, the encoded event's `fields` and resulting `state`; a `Schema.Redacted`
  field is recorded as `"<redacted>"`) and diagnostic (`diagnostic`: code,
  `where`). An entry is `{ seq, at, kind, name, detail, traceId, spanId }`; the ids are the Effect span's, so a
  navigation's loaders share its `traceId`. Read `(yield* EventLog).entries()`; record your own with
  `yield* note(kind, name, detail)`. Without the layer nothing is recorded.
- `EventLog.layer`, `Replay.layer` and `WebMcp.layer` each add their hooks to the ones provided around them: provide
  them one after the other (`Layer.provide`, `Layer.provideMerge`), not merged side by side (only one would watch).
- **Time travel**: provide `Replay.layer` (it needs the `EventLog`) to the router and `render`. `const replay = yield* Replay`;
  `replay.goTo(seq)`, `replay.back`, `replay.forward` show each live actor in its recorded state through its handle (views update
  fine-grained) and move the router to the recorded location; the actors are not touched, so no `.task` runs again.
  While travelling the app is read-only: sends through a handle and navigations are ignored; live work goes on and is recorded,
  and `replay.resume` shows it. Actors are matched by their machine's `name` and start order.
  `replay.recording()` is the log (encode it with `Recording`); `replay.load(recording)` travels in an exported one, in a fresh app.
- **Devtools**: in the browser, `Devtools.layerClient({ url: "/__sigil/log", page })` (needs the `EventLog` and an
  `HttpClient`; provide it inside `Replay.layer` for `go_to`) posts new entries every 250 ms and resends what failed. On the Node server, `Devtools.layer({ path: "/__sigil" })`
  adds `POST`/`GET /__sigil/log` and an MCP server at `/__sigil/mcp` with the tools `list_pages`, `get_log`
  (`page`, `kinds`, `since`, `limit`), `get_trace` (`traceId`), `get_diagnostics` (each with its what and fix), `get_recording`
  (`page`) and `go_to` (`page`, `seq`; no `seq` goes back to live; the page applies it at its next post, which `layerClient` makes every 250 ms).

## Ports

A port is the one typed door to the outside world (a WebSocket, a widget, the page that embeds the app):
`const chat = Port.make({ name: "chat", incoming, outgoing })`, both Schemas encoding to JSON (make each a tagged
union). Inside, a state listens in its `.spawn`: `chat.listen(self, (message) => Event.Heard({ … }))` (leaving the
state stops it), and a task sends: `yield* chat.send({ _tag: "Say", text })`. Both need `Connected<"chat">`, a
service like any: unconnected, the app does not compile. Outside, `const app = Port.app(chat)` (provide
`app.layer`) gives JS land `app.ports.chat.subscribe(fn)` and `app.ports.chat.send(json)` (`false` when rejected;
sent before the app runs, held until it does); `Port.layerSocket(chat)` connects it to the current `Socket`
(`Socket.layerWebSocket(url)`) as JSON text frames, and opens it again when it closes (`{ reconnect }`, a
`Schedule`; 250 ms doubling up to 10 s). `Port.layerEventSource(port, url)` reads a server's events (each `data` JSON
decoded with `incoming`; `{ post: url }` POSTs outgoing messages), open while a state listens, reconnecting
with `Last-Event-ID`; `Port.serve(port, { path, events, id, receive })` is the server's `HttpRouter` side,
with the same declaration (a port with no `outgoing` only receives). `port.status(self, (status) => Event.Link({ status }))`
in a `.spawn` makes the connection's status (`Connecting`, `Open`, `Reconnecting`, `Closed`; Schema
`Port.Status`) machine state; held while the replay travels, like messages. Delivery is at most once: a message sent while the connection closes is
lost (an outbox delivers writes); a message that comes while no state listens is dropped, as in Elm. A message `incoming` rejects, or a frame that is not JSON, is
dropped and reported as `SIGIL_PORT_REJECTED`. With an `EventLog`, each message is a `port` entry (`direction`
`in` / `out`, the encoded `message`); while the replay travels, incoming messages are held and delivered on
`resume`, in order, and nothing is sent again. Flags (startup data) are a Schema decoded where the app starts,
passed as props or `useMachine`'s `input`.

## WebMCP tools

Provide `WebMcp.layer` at the app's root (around the Layer that renders and `Router.layer`; `WebMcp.layerFor(modelContext)`
for a test's fake) and the page's actions
become WebMCP tools for in-browser agents (`document.modelContext.registerTool`); where the browser has none,
nothing is registered. Each running machine registers, while its component is mounted, one tool per event
(`<name>.<Event>`; its `inputSchema` is the JSON Schema of the event's fields; a call decodes the input with
the Schema, sends the event and returns the next state, or an error when the input is invalid or the state did
not take the event), `<name>.run` for a value machine with a task (waits and returns `Done` or `Failed`), and
`<name>.state` (read-only; `Schema.Redacted` fields read `"<redacted>"`). `<name>` is the machine's `name`; a second
running instance is `<name>-2`. An `Actor.make` actor (a service's) registers its tools while its Scope is open. Events whose tag starts with `$` are never tools. `useMachine(m, { name, tools: { description,
events: { Delete: "Deletes the account.", Reset: false }, run } })` describes them or hides one (`false`);
`tools: false` hides the machine. The router registers `navigate` (`{ route: "/notes/:id", params: { id: "2" },
search }`, in their URL form): it waits until the page has loaded and returns the URL and each match's status.
A tool the browser refuses is reported as `SIGIL_TOOL_REJECTED`.

## Errors and their fix

Every report starts with its code, then says where it happened (`in:`) and what to do (`fix:`), such as
`[SIGIL_NO_ROUTER] A Link or an Outlet was rendered where no Router service is.` Logged reports carry the
`sigil.code` log annotation. `sigil/diagnostics` exports each code as a constant (`SIGIL_NO_ROUTER`, …),
`report`, `SigilError` (what is thrown: a `Data.TaggedError`, `_tag: "SigilError"`, with `code`), `diagnose` (logs one) and the type `Diagnostic`.

<!-- diagnostics: written by `node scripts/check-docs.mjs --write` from src/diagnostics/codes.ts -->

| Code                                 | You see                                                            | What happened                                                                                                                                               | Fix                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SIGIL_COMPONENT_FAILED` (run)       | [SIGIL_COMPONENT_FAILED]                                           | A component body failed, or waited, and no error boundary is above it.                                                                                      | Read the cause; load data with a `query` (`yield* query.use(arg)`), and handle failures with `recover`.                                                                        |
| `SIGIL_DATA_NOT_SENT` (warning)      | [SIGIL_DATA_NOT_SENT]                                              | A route's loader ran on the server, but the route has no `schema`, so its data was not put in the page: the browser runs the loader again.                  | Give the route a `schema` for its data (`schema: Schema.Array(Note)`).                                                                                                         |
| `SIGIL_DEAD_LETTER` (warning)        | [SIGIL_DEAD_LETTER]                                                | An outbox write was refused by the server (it failed, not the network) and moved to the dead letters.                                                       | Show it to the user from `outbox.dead`, then `retry` or `discard` it.                                                                                                          |
| `SIGIL_HYDRATION_MISMATCH` (warning) | [SIGIL_HYDRATION_MISMATCH]                                         | The browser built another view than the server drew; the differing nodes were drawn again.                                                                  | Render both from the same state: start the browser with `start(container)`, which hydrates `RouterView()` once the router took the server's state, and give routes a `schema`. |
| `SIGIL_LOADER_WATERFALL` (warning)   | [SIGIL_LOADER_WATERFALL]                                           | A `beforeLoad` took longer than `slowBeforeLoadMs`: every loader of the navigation waited for it, one step after the other.                                 | Keep `beforeLoad` to checks and route context; load data in `loader`, where all the loaders of a navigation run in parallel.                                                   |
| `SIGIL_MISSING_PARAM` (run)          | [SIGIL_MISSING_PARAM]                                              | An href was printed without one of its route's path params.                                                                                                 | Pass every param of the route: `route.href({ params: { … } })`.                                                                                                                |
| `SIGIL_MISSING_SERVICE` (types)      | tsc: `Effect<…, never, Notes>` is not assignable / missing `Notes` | A component, page or loader yields a service that nothing provides.                                                                                         | Provide its Layer to the Effect that calls `render` or `Router.layer`.                                                                                                         |
| `SIGIL_NAVIGATION_FAILED` (run)      | [SIGIL_NAVIGATION_FAILED]                                          | A loader, `beforeLoad` or page threw a defect during a navigation.                                                                                          | Read the cause below it; fail with a typed error instead of throwing.                                                                                                          |
| `SIGIL_NEEDS_RENDER` (types)         | tsc: needs `render` (a scoped Effect) to provide                   | A view that needs services was given to an `Unsafe` renderer.                                                                                               | Use `render` (or `renderTree`) instead of the `Unsafe` form.                                                                                                                   |
| `SIGIL_NO_APP_MARKER` (run)          | [SIGIL_NO_APP_MARKER]                                              | The template given to `renderDocument` has no `<!--app-->` marker, so the page has nowhere to go.                                                           | Put `<!--app-->` inside the app's container in `index.html`: `<div id="app"><!--app--></div>`.                                                                                 |
| `SIGIL_NO_ROUTER` (run)              | [SIGIL_NO_ROUTER]                                                  | A `Link` or an `Outlet` was rendered where no `Router` service is.                                                                                          | Render it inside `RouterView()`, or give it one with `provideService(view, Router, router)`.                                                                                   |
| `SIGIL_NO_RUNTIME` (run)             | [SIGIL_NO_RUNTIME]                                                 | A component whose body is an Effect was built by `renderUnsafe` or `renderTreeUnsafe`.                                                                      | Render it with `render`, `renderTree` or `mount` (scoped Effects).                                                                                                             |
| `SIGIL_PORT_REJECTED` (warning)      | [SIGIL_PORT_REJECTED]                                              | A message came in through a port that its `incoming` Schema does not decode (or a socket frame that is not JSON); it was dropped before any machine saw it. | Send what the port's `incoming` Schema decodes (the Schema's issue follows `in:`), or change the Schema.                                                                       |
| `SIGIL_TOOL_REJECTED` (warning)      | [SIGIL_TOOL_REJECTED]                                              | The browser refused to register a WebMCP tool (`document.modelContext.registerTool` rejected), so agents do not see it.                                     | Read the cause: a tool of the same name registered outside sigil, or a page that is not a secure context.                                                                      |
| `SIGIL_UNCHECKED_LOADER` (run)       | [SIGIL_UNCHECKED_LOADER]                                           | A route loads data but neither it nor a route below it has a page, so its loader's services are not checked.                                                | Add `Route.page(route, (match) => …)` for it or a child.                                                                                                                       |
| `SIGIL_VIEW_OUTSIDE_RENDERER` (run)  | [SIGIL_VIEW_OUTSIDE_RENDERER]                                      | A view was built with no renderer running, for example at module top level.                                                                                 | Build views inside `render` or `mount`, not at module top level.                                                                                                               |

<!-- /diagnostics -->

## Testing

- **Scenes** test what a user does, through the DOM, at unit speed (`it.effect`):
  `const scene = yield* Scene.make(RouterView(), { url: "/notes", layers: [Notes.layer, Router.layer({ root, pages })] })`
  (the scene provides an in-memory `History`, an `EventLog` and a `Reactivity`; each layer is built on those and
  the layers before it). Find elements with `role("button", { name: "Save" })` (implicit roles per HTML-AAM:
  `<output>` is `status`, `<header>` / `<footer>` are landmarks only outside sectioning content and `<main>`;
  names per accname: a `status` is named by its label, not its text), `role("heading", { level: 2 })`,
  `label("Title")`, `text(...)` (read as `innerText`: block-like elements apart), `.in(scope)`: a step needs
  exactly one match, and a failure lists the candidates. Steps are Effects: `scene.click`, `dblclick`, `hover`,
  `type`, `upload(locator, files)`, `press(key, locator?)`, `select`, `navigate`, `advance(duration)`,
  `run(effect)`; each settles before and after (it runs what is scheduled and, while a navigation, a reload, a
  query lookup or a task is busy, moves the `TestClock` to the next timer). `{ running: ["save"] }`
  lets that machine's task run past the step, `{ until: "pending" }` stops time once only timers are left (to
  look at a pending navigation), both until `scene.settle`. A step returns `{ writes, computations,
defaultPrevented }`: DOM mutation records and computed / watcher runs it caused (bound them to keep updates
  fine-grained), and whether a listener cancelled its event (a `HostEffects.keys` handler returns `true` when it
  handled the key). Assert with `scene.expect(locator)`'s `toHaveText`, `toHaveTexts`, `toBeVisible`,
  `toBeHidden` (in the page, not shown; fails when nothing matches), `toBeAbsent` (no match, shown or hidden),
  `toBeDisabled`, `toBeEnabled`, `toHaveValue`, `toBeFocused`, `toHaveAttribute`, and `scene.expectUrl`,
  `scene.expectLog(kind, { name, detail })`. A defect, a typed failure nobody handles, an error log (every
  `SIGIL_*` error report) or a throwing listener fails the step, unless wrapped in `scene.expectFailure(match)`.
  `Scene.renderPage(href, { root, pages }, { layers })` renders a page as the server would under the `TestClock`
  (`renderPage` alone never ends there: nothing moves time).
- **Property checks**: `check(machine, (state) => invariant, { runs, maxLength, seed, input | from })` generates
  event sequences from the machine's event Schema, runs their transitions (no services needed) from the initial
  state (made from `input`) or `from`, and fails with the shortest sequence that breaks the invariant.
- State runs without a DOM: `const handle = yield* Actor.make(machine)` in `Effect.scoped`, `handle.send.X(…)`,
  then assert `handle.select(f)()` (or `handle.value()`); `handle.run(input)` and `yield* Effect.sleep` /
  `TestClock` for a task. Owners too: `owner((dispose) => …)`.
- Machines: `simulate(machine, events, { input } | { from })` runs transitions only (no state work, no services).
  A scene settles with a `.timeout` pending (a timer is not busy work): move time with `scene.advance`.
- Views without a DOM: `yield* renderTree(view)` / `yield* renderToString(view)` (or `renderTreeUnsafe` for a
  view that needs no service) and `textOf`, `findAll`.
- The router runs anywhere with `History.layerMemory(url)`; `yield* router.settled` waits for loaders. Loaders are
  Effects, so `TestClock` drives their delays under `@effect/vitest`.
