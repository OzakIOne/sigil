# sigil design

sigil is an Effect frontend framework with fine-grained updates instead of a virtual DOM, statecharts as the
only writers of app state, and a layout router on Effect's HttpRouter matcher. The reasons behind each choice are in [comparison.md](comparison.md) and [research/](research/).

## Layers

```mermaid
flowchart TB
  subgraph app["App (examples/notes)"]
    routes["routes.tsx: route tree, loaders, guards"]
    pages["pages/*.tsx: JSX"]
    services["Notes, Session: Context.Service + Layer"]
  end
  subgraph kit["@sigil/kit"]
    dialog["Dialog: machine + connect, use"]
    tabs["Tabs: machine + connect, use"]
  end
  subgraph sigil["sigil"]
    signal["sigil/signal: computed, watch, owner tree (read-only)<br/>fromStream (Effect ↔ owner)"]
    dom["sigil/dom: h builder, DOM host, regions, For, Show, bind"]
    machine["sigil/machine: Machine, State, Event, the actor, Actor.make, useMachine, select, project"]
    router["sigil/router: Route tree, pages, Router, Link, Outlet"]
  end
  effect["effect: Fiber, Scope, Layer, Schema, AsyncResult, FindMyWay"]
  pages --> dom
  pages --> router
  pages --> kit
  routes --> router
  kit --> machine
  dom --> signal
  router --> signal
  router --> effect
  machine --> effect
  machine --> signal
  signal --> effect
  services --> effect
```

Machines know nothing about rendering. sigil defines them (`Machine.make`) and runs them in one actor, which
every renderer uses: sigil reconciles its state into the signal engine behind `select` and `project`, React
reads the handle with `useSyncExternalStore`, effect/ui into a Model.

### What watches the app

The core (actors, the router, queries, ports, diagnostics) imports none of the features that watch it. It
reads one Effect, `Instrumentation`
([instrumentation.ts](../packages/sigil/src/instrumentation/instrumentation.ts)): an actor about to start
(its id, the state it starts from, its inspections, what runs once it started), the router once it runs, work
still going on, an entry recorded, and whether the user's sends and navigations are paused. `EventLog.layer`,
`Replay.layer`, `WebMcp.layer` and a scene each provide their hooks under their own key (`part`) and pass on
the keys they were given; `Instrumentation` combines every key it finds. So their Layers compose in any order:
chained with `Layer.provide` or `Layer.provideMerge` either way, or merged side by side with `Layer.mergeAll`.
By default every hook is absent and the core
checks before it allocates: an actor started with nothing watching costs no finalizer, closure or Effect for
them, and an app without the replay or WebMCP bundles none of their code.

## State: machines are the only writers

App state has one writer: a machine (an actor started by `useMachine`, or by `Actor.make` for a service). An event changes it
through a transition; a view reads it through the handle. There is no writable value in the public API.

Why:

- **One place values change.** A wrong value is found by reading one machine's transitions, not every closure
  that holds a setter.
- **Named changes.** Every change is an event with a Schema; the event log records each transition (`from`,
  `to`, `event`, with the Schema-encoded event and state), so devtools and agents see why the UI changed, not only
  that it did, and `sigil/replay` can show any recorded point again (time travel) without running work.
- **Async work belongs to a state.** What the user causes is a state's `.task`: leaving the state interrupts
  it, and a result that arrives after is dropped. A `Saving` state without a `Save` transition ignores a double
  click; "pending" is `matches("Saving")`; an item shown before its write finishes is state that the failure
  event's transition drops. No queue mode, no pending flag, no overlay to revert.
- **Schema state.** State and events are Schema data, so SSR can dehydrate a machine's state like loader data,
  and tests check transitions with `simulate` without running work.
- **Uniform code.** A counter, a form and a dialog are written the same way, by people and by agents.

How fine-grained updates are kept. The signal graph ([§1](#1-the-signal-engine-synchronous-core-effect-around-it))
is the engine behind them; apps do not write to it. `useMachine` subscribes to the actor, and on each
snapshot it updates two kinds of readers ([machine/signal.ts](../packages/sigil/src/machine/signal.ts)):

- `handle.select(f, equals?)` is a computed of `f(state)` that notifies only when its value changes
  (`Equal.equals` by default, so a transition that rebuilds equal data notifies nothing).
- `handle.project(f?, { key })` is a projection ([machine/project.ts](../packages/sigil/src/machine/project.ts)):
  a read-only proxy over `f(state)` with one signal per property read. A new snapshot is reconciled into it:
  arrays are matched by key (`id` by default), and only the signals of values that differ are written, in one
  batch. Writing to it throws; its type, `Projected<A>`, makes every property `readonly`.

Measured in [fine-grained.test.ts](../packages/sigil/test/fine-grained.test.ts) with a `MutationObserver`:
an event that changes one selected value causes exactly one `characterData` mutation, on that value's text
node; renaming row 500 of a 10,000-row projected list causes one `characterData` mutation and 0 key reads by
`For` (it does not walk the list, since the order did not change); removing a row and adding one keeps every
other row's element.

## 1. The signal engine: synchronous core, Effect around it

[`signal/core.ts`](../packages/sigil/src/signal/core.ts) is a push-pull graph (Reactively / alien-signals
family). A write marks dependents `DIRTY`/`CHECK`; a read refreshes only what is stale; watchers flush once
when the outermost write ends. Every computation is an owner: rerunning or disposing it disposes its children
and runs `onCleanup`s. Its writers are the framework's own: `useMachine` (for `select` and `project`), the
router's matches, `fromStream`, queries. Apps get the read side from `sigil/signal`:
`computed`, `watch`, `untrack`, `selector`, `onCleanup`; hosts and adapters get the owner tree (`owner`,
`getOwner`, `runWithOwner`) from `sigil/host`.

Effect does not track reads, so it is not the signal graph (see
[effect-primitives.md §4](research/effect-primitives.md)). It does everything around it:
[`signal/effect.ts`](../packages/sigil/src/signal/effect.ts) ties fibers to owners, and machines tie them to
states. Each is an Effect yielded in a component body, so the services it needs become the component's:

```ts
const Note = component((props: { readonly id: Accessor<number> }) =>
  Effect.gen(function* () {
    const notes = yield* Notes // a service: part of the view's type
    const note = yield* noteQuery.use(props.id) // AsyncResult<A, E>, cached and shared by argument; a new
    // argument shows the previous value with waiting: true until its own settles
    const editor = yield* useMachine(noteEditor) // Saving's .task runs notes.save; leaving Saving interrupts it
    yield* Effect.forkScoped(notes.watch) // interrupted when the component is removed
    return h.article(
      h.h1(() => AsyncResult.getOrElse(note(), () => "…")),
      h.button({ onClick: () => editor.send.Save() }, () =>
        editor.matches("Saving") ? "saving…" : "save",
      ),
    )
  }),
)
```

A body that is an Effect runs synchronously with the services `render` was given and a Scope that closes
when the component is removed; it must not wait (load with a query: `yield* query.use(arg)`).

## 2. Views: regions instead of a VDOM

The code below lives in `render/view.ts` behind a `Host` port; the DOM is one host among several. See [adapters/README.md](adapters/README.md). The default syntax is the typed `h` builder;
JSX is the optional `@sigil/jsx` package.

[`render/view.ts`](../packages/sigil/src/render/view.ts), with the DOM host in
[`dom/host.ts`](../packages/sigil/src/dom/host.ts). The builder (or JSX) builds `View`s lazily under the
inserting owner.

- A function prop (`class={() => …}`) is one watcher that sets one attribute.
- A function child (`{() => …}`) is a region between two comment markers. A string updates the text node in
  place; anything else replaces what is between the markers (by range, so nodes a nested region inserted
  later are removed too).
- `bind={api.trigger}` takes a part's reactive **binding** (renderer-neutral: `role`, `expanded`, `onPress`,
  `onKey`, …), which the host's `normalize` turns into its props (`aria-expanded`, `onClick`, `onKeyDown` on
  the DOM); keys that appear, change or disappear are patched, and event handlers are swapped without
  re-adding listeners. This is how machine parts reach any host.
- `For` keeps one owner and one DOM range per key and moves ranges on reorder. `Show` switches branches.

No compiler: `{count}` or `{() => count() + 1}` is reactive, `{count()}` is read once. The accessors come from
a machine's `select` or `project`, a `computed`, a query or a match; a function prop that reads a projected row's
`title` reruns when that title changes and for nothing else.

### Services in the type

A view is `View<Tag, E, R>`, in `Effect<A, E, R>` order. `R` is the union of the services its components yield: a component whose body is
an Effect adds its own `R` and `Scope`, and `h`, `For` and `Show` collect the `R` of their children
(`ServicesOf`). `render`, `mount`, `renderTree` and `renderToString` are Effects that require `R`, so a missing
service fails to compile where the app is assembled, not when the view is built. The `Unsafe` forms run
outside Effect and accept only views with no service. JSX has one element type and cannot carry `R`, so it
accepts only service-free components (`ServiceFreeChild`); islands are the same, because nothing would
check their services. A route's fallbacks (pending, not found, error) may need services: they join the
route's, which `Router.layer` requires, like its page's and loaders'.

## 3. Machines: zag's split, state-owned work

sigil defines machines and runs them ([machine/definition.ts](../packages/sigil/src/machine/definition.ts),
[machine/actor.ts](../packages/sigil/src/machine/actor.ts)); the builder keeps
[effect-machine](https://github.com/cevr/effect-machine)'s names and semantics, which it started from. There
are two ways to write one. One value, with or without the work that submits it, is a `valueMachine`
([machine/constructors.ts](../packages/sigil/src/machine/constructors.ts)), which builds an ordinary machine:
the same actor, event log entries and handle, not a second way to hold state. States that carry different data
(a dialog, a wizard, a connection that retries) get a statechart written with `Machine.make`; the kit and the
dashboard show them in use ([kit/dialog.ts](../packages/kit/src/dialog.ts),
[dashboard/connection.ts](../examples/dashboard/src/connection.ts)), and the [guide](guide/05-machines.md) shows
the API. What the definition gives:

- a `name`, which the event log, the replay, element ids and WebMCP tools use for its actors;
- states and events are Schema tagged unions, with data in the state that has it;
- work owned by a state (`.spawn`, `.task`, `.timeout`, `.each`) is interrupted when the state is left, and a
  task's result or a timeout event that belongs to an entry that already ended is dropped;
- the same work for many items (uploads, a write queue) is a list in the state and `.each`: the actor keeps one
  run per key in step with the list after every transition, each in its own Scope inside the entry's, so
  cancelling one, cancelling all or queueing are transitions on the list, not child actors (which the actor
  does not have);
- services flow through `R`, so machine work reads services like any Effect;
- `simulate` checks transition paths without running work or needing services; actors are tested with
  `TestClock`.

The actor runs it: a send is a function call that runs the transition, writes the state, closes the Scope of
the state it leaves (its synchronous finalizers run before the next state's work starts), forks the work of the
state it enters into a new Scope and tells the handle, before it returns; events sent meanwhile wait in order.
Guards, `reenter`, immediate transitions, postponed events, final states and background work are kept; replies,
supervision, persistence and child actors are not. A machine that only transitions holds no fiber, queue or
Scope, so a live machine costs a couple of KB and a send a few hundred nanoseconds (the density benchmark in
[performance.md](performance.md#machine-density)). A subscriber or an inspector that throws is reported to the
`ErrorReporter`s; a transition or state work that dies stops the actor and is reported. `useMachine` runs an
actor in a component's Scope; `Actor.make` in any Scope (a service's Layer), with the same handle, so a
service's machine is in the event log, the replay and WebMCP too. The React and effect/ui adapters run the same
actor.

What sigil adds ([sigil/machine](../packages/sigil/src/machine)):

| Piece                                                | Why                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Elements` service                                   | stable ids for an actor's parts: what parts point at each other with, and how machine work names elements; each actor gets its own                                                                                                                                                                                                     |
| `HostEffects` service                                | the host's platform work (focus, focus trap and restore, keys, a press outside, scroll lock); `render` provides the browser's, `renderTerminal` the terminal's, and the React and effect/ui adapters the browser's, so a kit machine never touches a platform                                                                          |
| `yield* useMachine(machine, { input, provide, id })` | starts the actor with the component's services, `Elements`, the renderer's `HostEffects` and `provide`; its other services become the component's; returns a `MachineHandle`; stops it with the component. `Actor.make` is the same for any Scope                                                                                      |
| `Handle` / `MachineHandle`                           | what `connect` reads: `state()`, `send`, `matches`, `elements`; every renderer builds one. sigil's adds `select`, `project` and `can`                                                                                                                                                                                                  |
| senders (`makeSenders`)                              | `handle.send` has one function per event of the machine's event Schema, typed by its fields (`send.Open({ by })`); events whose tag starts with `$` are the machine's own and get none                                                                                                                                                 |
| `anatomy`                                            | each part's `component` and `part` names (`data-component` / `data-part` on the web), as in zag                                                                                                                                                                                                                                        |
| `valueMachine`                                       | the short form for one value: its `schema`, the `events` that change it and how (`on`, pure), and optionally one `task` that works on it (`run({ value, input })`, with an `input` read at the click: `Idle`, `Running`, `Done`, `Failed`); its handle adds `value`, and with `task` also `run`, `running`, `result`, `error`, `reset` |

The kit's components export their `State` and `Event` schemas, an **options service** with per-instance
configuration (`modal`, `autoCloseMs`, …) read by the machine, and `setup(input)` returning what any
renderer's `useMachine` takes. A controlled prop is an event the renderer sends when the prop changes
(`dialog.setOpen(open)`), and a change the parent wants to hear about is the renderer watching the API
(`api.open()`); there is no props reconciliation and no callback inside the machine.

Two costs:

- **Stopping is asynchronous.** Removing a component stops its actor at once (later sends are dropped), but
  the current state's work is interrupted a moment after the owner is disposed, not before `dispose` returns. A document listener of a just-removed dialog can see
  one more event; the dialog's handlers only send events to the stopped actor, which drops them.
- **Bundle:** see [performance.md](performance.md).

## 4. Router: FindMyWay + TanStack's lifecycle as one fiber

[`router/route.ts`](../packages/sigil/src/router/route.ts),
[`router/router.ts`](../packages/sigil/src/router/router.ts),
[`router/components.ts`](../packages/sigil/src/router/components.ts).

### Routes

```ts
export const noteRoute = Route.make(notesRoute, {
  path: ":id",                                    // HttpRouter path syntax
  params: { id: Schema.FiniteFromString },        // merged with the parent's params
  loader: ({ params }) =>                         // an Effect: typed E, services in R
    Notes.use((notes) => notes.get(params.id)).pipe(
      Effect.catchTag("NoteNotFound", () => Effect.fail(Route.notFound())),
    ),
})

export const adminRoute = Route.make(rootRoute, {
  path: "admin",
  beforeLoad: Effect.fnUntraced(function* () {    // middleware: redirect or extend the context
    const user = (yield* Session).user()
    if (Option.isNone(user)) return yield* Route.redirect(loginRoute, { search: { redirect: "/admin" } })
    return { user: user.value }
  }),
})

// What a route renders is its page, given the route's match:
Route.page(noteRoute, (note) => <h1>{() => note.data().title}</h1>)
// note.data(): Note, note.params.id: number, note.search(), note.context(), note.setSearch
Route.page(noteRoute, Route.lazy(() => import("./pages/NotePage.tsx")))   // code-split page
<Link to={noteRoute} params={{ id: 2 }}>Two</Link>   // typed params; preloads on hover/focus/touch
```

### Pages

Routes describe URLs and loading; pages are given to `Router.layer` separately, one `Route.page(route, body)`
per route that renders something. The body receives a `MatchHandle` typed by that route, so reading another
route's data is not expressible: there is no hook that takes a route. A child component gets the match or its
data as a prop. A page body may be an Effect like a component's, and its services join those of its route's
loaders in the `R` that `Router.layer` requires. A route that loads data with no page at or below it would
leave its loader's services unchecked, so `Router.layer` fails on it.

Only leaves are registered in FindMyWay, by full path, so ranking (static > param > wildcard) comes from the
same radix tree HttpRouter uses on the server. A layout matches when one of its children does.

### A navigation

```mermaid
sequenceDiagram
  participant H as History
  participant R as Router fiber
  participant B as beforeLoad (serial)
  participant L as loaders (parallel)
  participant UI as matches signal
  H->>R: push /notes/3 (interrupts the previous navigation fiber)
  R->>R: FindMyWay.find → branch [root, notes, note], then decode params + search
  R->>B: root → notes → note, context accumulates
  B-->>R: Redirect → history.replace, stop
  R->>L: kept matches reuse data, others go through the cache
  alt all loaded within pendingMs (1000)
    L-->>R: outcomes
  else too slow
    R->>UI: commit branch with pending matches (pendingComponent)
    L-->>R: outcomes, then wait out pendingMinMs (500)
  end
  R->>UI: commit in one batch (data, status, location)
  R-->>L: background revalidation for stale-but-shown entries
```

A match is `route id | own path params | loaderDeps`, its cache key. Its object is reused while the id stays
the same, so a layout keeps its DOM and its data when only the child changes, and pages read `data`/`search`
through signals that update in place. Search changes that are not `loaderDeps` never reload. A page stays
mounted while its route and own params stay the same: a `loaderDeps` change loads the new match and shows its
data in the same page (a search field bound to a dep keeps its focus), unless the load takes `pendingMs`.

Superseded navigations are interrupted fibers. A navigation's own loads are interrupted with it; a preload's
load keeps running to warm the cache, and a navigation that needs the same entry joins its fiber.

### Defaults

| Option                       | sigil                                                 | TanStack               | Why                                                                                       |
| ---------------------------- | ----------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| `preload`                    | **`"intent"`**                                        | `false`                | hover → click is the most common navigation; Effect UI also preloads on intent            |
| `preloadDelay`               | 50 ms                                                 | 50 ms                  | skip pointer fly-overs; cancelled on `mouseleave`                                         |
| `staleTime`                  | 0                                                     | 0                      | re-entering a route revalidates in the background                                         |
| `preloadStaleTime`           | 30 s                                                  | 30 s                   | a hover then a click loads once                                                           |
| `gcTime`                     | 5 min                                                 | 5 min                  | back/forward shows data instantly                                                         |
| `pendingMs` / `pendingMinMs` | 1000 / 500                                            | 1000 / 500             | no spinner for fast loads, no flash for slow ones                                         |
| search values                | JSON, Schema per field                                | JSON, `validateSearch` | `?page=2` is a number; a bad value falls back to its default instead of failing the route |
| not found                    | nearest `notFoundComponent`, inside the layouts       | fuzzy (same)           | the shell stays                                                                           |
| matching                     | case-sensitive, trailing slash ignored                | case-insensitive       | different spellings are different URLs                                                    |
| scroll                       | restore on back/forward, top on push, `#hash` scrolls | same                   |                                                                                           |

### No route masks

TanStack's route masks show one URL and run another: the real location is kept in `history.state`. sigil
does not have them, because the URL is the router's location everywhere:

- The server only sees the URL shown. `history.state` survives a reload, so a reloaded masked entry would make
  the browser build another branch than the server rendered (a hydration mismatch), unless the mask is
  dropped on reload, and then the page changes under the user.
- Every reader of the location would have to pick one of two: a `Link`'s status (which follows the URL),
  `retain` (which reads the URL shown), scroll keys, `router.parse`, the live channel's resume, and agents
  that read the URL. That is a second path through each of them.
- What masks are used for is written another way. A modal over a list at the list's URL is a machine state
  of the list's page (`Dialog`); one that must survive a reload or be shared is a route with its own URL. A
  search field that should not show in the URL has a default (`Route.withDefault`), which is left out of URLs.

### Why not HttpRouter itself

It runs in the browser (proved in [effect-primitives.md §1](research/effect-primitives.md)), but it picks one
route per URL (no layouts), returns HTTP responses, and costs 31–69 µs per navigation. Size is not the
reason: tree-shaken by Vite, a client-side HttpRouter app is 32.8 kB gzip, less than a whole sigil routed app
(50.3 kB, which also carries the machines and the renderer) ([performance.md](performance.md#httprouter-size)).
FindMyWay alone is 4.2 kB and ~1 µs per match; `beforeLoad` keeps HttpRouter's middleware shape
(serial, can short-circuit, extends what the next step sees).

## Cancellation

Work has one owner and stops with it: a component's Scope (`query.use`, `Effect.forkScoped`, `useMachine`), a
machine state (`.task`), a navigation (loaders), or a shown match (its background reload, interrupted when a
navigation leaves the match; the reload's cached result is dropped, so the next visit loads again). A `query`
lookup is shared, so it is owned by its readers: the components that `use` its argument and the loaders that
wait on `get`. It is interrupted when the last one leaves while it is on its way, and keeps running while
another reader is there; a settled result stays in the cache until `gcTime`. `use` reads its new argument
before it releases the old one, so an argument that encodes the same keeps its lookup.

Down the wire, Effect does the rest: an interrupted `HttpClient` request aborts its `fetch`, the socket
closes, and Effect's HTTP server interrupts the handler's fiber (`HttpRouter` routes are interruptible by
default). `renderPage`, `singleFlight` and the live channel run in that fiber, so they stop with it.
[cancellation.test.ts](../packages/sigil/test/cancellation.test.ts) checks each case against a real
`NodeHttpServer` whose handlers record their interruption, and `pnpm browser:cancel` checks the browser cases
in headless Chrome.

## 5. App wiring

```tsx
const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  // requires Notes | Session (what the pages and loaders yield) and a History
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Notes.layer, Session.layer]),
)

Layer.launch(App).pipe(BrowserRuntime.runMain) // from @effect/platform-browser: reports defects, stops on unload
```

One Layer is the only wiring. Loaders, guards, component bodies, queries and machine work run
with it, and the compiler checks that it provides everything they yield. The router is disposed when the
Layer's Scope closes.

## Server rendering and server functions

The server runs the same router and pages: `renderDocument` settles the request's navigation (no pending UI:
nobody sees the page until it is done), renders `RouterView()` to HTML and embeds the loader results of the
routes with a `schema`, keyed by match id (a route's id is its place in the tree, so both sides agree).
`start` in the browser lets the router take that state before hydrating, so the view it builds is the one the
server drew. A server function ([fn/fn.ts](../packages/sigil/src/fn/fn.ts)) is an Effect RPC: its Schemas
are the contract, `serverFns` serves it and gives each request a `ServerFns` (an `HttpRouter` middleware) that runs it in place, in the request's fiber, during a server render, and its answer is a
single-flight write. Its form is a plain `POST` of the same payload, so a page works before its script runs.
`@sigil/vite`'s `server` option serves the server entry in dev and preview and builds it with the client, as
its server handler: Effect's `NodeHttpServer` (`node`), or `HttpRouter.toWebHandler` (`web`: a Worker's
`{ fetch }`, which dev and preview reach through a Node-to-`Request` adapter).

## 6. Verification

- `pnpm test`: vitest + happy-dom: the signal engine (laziness, diamonds, cleanup), DOM (in-place text, keyed
  moves, nested region removal, hydration repair), machines (`select`, `project`, `valueMachine`,
  work interrupted on exit, `TestClock`), router (nested layouts, kept layout data, redirect, context, search
  defaults, preload once, superseded navigations, pending UI timing, not found, reactivity keys), queries,
  cancellation down to a real HTTP server,
  server rendering, the live channel, cross-tab, outbox, event log and devtools, typed failures, and the kit
  (dialog ARIA, focus, Escape, outside pointer, controlled; tabs keyboard). `pnpm coverage` holds line, branch,
  function and statement thresholds.
- `pnpm check`: Vite build, `tsc` with the Effect language-service diagnostics, oxlint, Prettier,
  `scripts/check-docs.mjs` (guide snippets, the errors table) and `scripts/proofs.ts` (the
  mistakes in `forbidden/` must not compile, with their exact errors).
- Browser gates in headless Chrome: `pnpm bench:leaks` (mount and unmount a list, an open dialog and a routed
  app 50 times; DOM nodes, listeners and heap must not grow), `pnpm bench:memory` (heap after 10,000 rows
  against Solid's), `pnpm browser:kit` (kit keyboard, focus and axe-core), `pnpm browser:cancel` (removed
  components and left routes interrupt their handlers on a real server) and `pnpm browser:webmcp` (the notes
  example in Chrome with `--enable-features=WebMCP`, driven as an agent through `getTools` / `executeTool`).
- The example was driven in headless Chrome: preload-then-click renders in ~50 ms, note 3 keeps the old page
  then shows "Loading…", a superseded click wins, `Add note` shows pending then invalidates, typed search
  round-trips, `/admin` redirects and comes back after sign-in, tabs and dialog work by keyboard,
  unknown URLs render inside the shell.

## Next steps

Ordered by value for the effort. The ideas come from [solid-and-atom.md §4](research/solid-and-atom.md) and
[ecosystem.md §5](research/ecosystem.md).

1. **Split `watch` into compute + apply and forbid writes inside computations** (S; Solid). `query.use`
   subscribes from inside a watcher, which can write a result signal and re-enter the flush. Machines are the only app
   writers, so the remaining writers are the framework's.
2. **Async computeds as fibers**: `computed.effect(() => Api.user(id()))` (M; Atom `makeEffect`).
3. **Less accessor tax**: cached tagged templates with `cloneNode` (no build step), or
   `babel-plugin-jsx-dom-expressions` targeting `sigil/dom`; plus root event delegation (M).
4. **Navigation API + view transitions + blocking** (a blocker as a machine) (M).
5. **Machine hierarchy in the event log** (L).
6. **Dehydrate machine state** (M): a `useMachine` option naming the actor, so `renderPage` encodes its state
   with the machine's Schema and the browser's actor starts from it instead of `initial`.
7. **Projections without a proxy per object** (S/M): rows read through `project` cost a `Proxy` and a signal
   per property read; measure against the 10,000-row bench and compile known shapes to plain getters.
