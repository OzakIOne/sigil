# Glossary

One word per idea, the same in code and docs. `pnpm check` runs
[`scripts/check-docs.mjs`](../scripts/check-docs.mjs), which fails on the retired words at the bottom of this
page and on guide snippets that no longer match the code.

## Naming rules

- **"Context" means only the router's context**: the record `beforeLoad` builds for child routes. Effect's
  `Context` is called **services**. Values passed down the owner tree are **provided** and **injected**.
- **"Scope" means only an Effect `Scope`.** A state's lifetime is a Scope; a machine's DOM ids are its
  **elements**.
- **"Service" means only an Effect service** (`Context.Service`). A running machine is an **actor**.
- **`Unsafe` suffix**: the function runs outside Effect and returns a `dispose` you must call
  (`renderUnsafe`, `mountUnsafe`, `renderTreeUnsafe`); it accepts only views that need no service. The name
  without the suffix is a scoped Effect that requires the view's services and disposes it when its Scope
  closes (`render`, `mount`, `renderTree`). This is Effect's own convention (`Scope.makeUnsafe`).
- **`use` prefix**: ties something to the current component's lifetime (`useMachine`). It only works while a
  view is being built.
- **"render" vs "mount"**: `mount` takes a host; `render` is mount with a specific host (`render` for the DOM,
  `renderTree` and `renderToString` for the tree, `renderTerminal` for the terminal).

## State — `sigil/machine`, `sigil/signal`

Machines are the only writers of app state; views read it through their handle. `sigil/signal` holds the
read-only inputs.

| Term           | Meaning                                                                                                                                                   | Code                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **select**     | An accessor of a function of a machine's state that notifies only when its value changes (`Equal.equals` by default).                                     | `handle.select(f, equals?)`                                  |
| **projection** | A read-only tree of a machine's state: reading a property subscribes to that property alone; arrays are matched by key (`id` by default). Writing throws. | `handle.project(f?, { key })`, `Projected<A>`, `KeyOf`       |
| **signal**     | The engine's writable cell, internal to sigil: `useMachine`, the router and `resource` write signals; apps read them through accessors.                   | `signal/core.ts`                                             |
| **accessor**   | Any function that returns a reactive value: a `select`, a `computed`, `() => a() + 1`.                                                                    | `Accessor<A>`                                                |
| **computed**   | A lazy, cached derivation of other accessors.                                                                                                             | `computed(() => …)`                                          |
| **watcher**    | A computation that reruns when what it read changes. Created by `watch`. Used for side effects on the DOM or the outside world.                           | `watch(() => …)`                                             |
| **untrack**    | Read without subscribing.                                                                                                                                 | `untrack(fn)`                                                |
| **owner**      | A node of the ownership tree. Computations, components and list rows are owners; disposing one disposes everything created under it.                      | `owner((dispose) => …)`, `Owner`, `getOwner`, `runWithOwner` |
| **cleanup**    | A function run when its owner reruns or is disposed.                                                                                                      | `onCleanup(fn)`                                              |
| **selector**   | `isSelected(key)` that notifies only keys whose answer changed.                                                                                           | `selector(source)`                                           |

## Effect — `sigil/signal`

| Term                | Meaning                                                                                                                                                            | Code                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| **subtree service** | A service given to the components inside one view; it leaves that view's `R`. The only way to pass a value down without props.                                     | `provideService(view, Tag, service)`              |
| **error boundary**  | What a component renders when its body fails or waits: a function of the `Cause`. A route's `errorComponent` is its page's.                                        | `ErrorBoundary`                                   |
| **recover**         | What a view shows instead when a component body inside it fails with a typed error; the errors leave the view's `E`, so renderers accept it.                       | `recover(view, (error) => …)`, `ErrorsOf<C>`      |
| **services**        | The Effect `Context` a component body runs with. A view's type carries the services it needs; `render`/`mount` require them.                                       | `View<Tag, E, R>`, `ServicesOf<C>`                |
| **component body**  | The function of a component; when it returns an Effect, it may `yield*` services and runs with a Scope closed on removal, a child of its parent component's Scope. | `component(() => Effect.gen(function* () { … }))` |
| **resource**        | An `AsyncResult` that reloads when its key changes; a new key interrupts the old fiber, the old value stays with `waiting: true`.                                  | `yield* resource(key, load)`                      |
| **AsyncResult**     | Effect's `Initial \| Success \| Failure` with a `waiting` flag. Every async value in sigil uses it.                                                                | `effect/reactivity`                               |

## Server-sent events — `sigil/sse`

| Term                   | Meaning                                                                             | Code                                                          |
| ---------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **server-sent events** | A `text/event-stream` response; each event's `data:` is JSON decoded with a Schema. | `events(url, schema)` (Stream), `sse(url, schema)` (accessor) |

## Views — `sigil/render`, `sigil/dom`

| Term                   | Meaning                                                                                                                                                                                | Code                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **view**               | A lazily built piece of UI. It knows nothing about the host; `View<T, E, R>` carries its root tag, the typed errors and the services its components need (in `Effect<A, E, R>` order). | `View<"li">`, `View<"div", never, Notes>`                            |
| **child**              | Anything a view can contain: views, text, accessors of children, arrays of children.                                                                                                   | `Child`                                                              |
| **content model**      | Which children an element accepts: `ul` only `li`, `input` none. Checked by the builder, not by JSX.                                                                                   | `ChildrenOf<"ul">`, `Only<"li">`                                     |
| **builder**            | The default syntax: one typed function per HTML element.                                                                                                                               | `h.ul(h.li("a"))`                                                    |
| **element**            | One host element with props and children, without a typed tag.                                                                                                                         | `element(tag, props, children)`                                      |
| **component**          | A function run when its view is built, under the inserting owner. Keeps the root tag of what it returns.                                                                               | `component((props) => …)`                                            |
| **Show / For**         | A conditional branch; a keyed list whose rows keep their nodes and owner.                                                                                                              | `Show({ when, children, fallback })`, `For({ each, key, children })` |
| **bind**               | A prop that spreads reactive part props onto an element.                                                                                                                               | `h.button({ bind: api.trigger })`                                    |
| **ref**                | A prop that receives the host node.                                                                                                                                                    | `ref: (el) => …`                                                     |
| **handler**            | An `on*` prop: a function, an Effect, or a function returning one, run in the component's Scope. A press is ignored while its last run goes on.                                        | `onClick: Effect.…`, `Handler`                                       |
| **host**               | What builds and updates real nodes: the DOM, an in-memory tree, a terminal. Eleven operations.                                                                                         | `Host`, `HostNode`, `domHost`, `treeHost`                            |
| **mount / render**     | Attach a view to a host container (see the naming rules above).                                                                                                                        | `mount`, `mountUnsafe`, `render`, `renderUnsafe`                     |
| **hydrate**            | Build a view against the server's HTML (from `renderToString`) in a container: adopt its nodes instead of creating them. A mismatch warns and redraws only the nodes that differ.      | `hydrate(view, container)`                                           |
| **service-free child** | A child whose views need no service (an Effect body's `Scope` is fine). JSX children, fallbacks and islands are this.                                                                  | `ServiceFreeChild`                                                   |
| **JSX**                | Optional syntax producing the same views. Cannot type children, and accepts only service-free components.                                                                              | `@sigil/jsx`                                                         |

## Machines — `effect-machine`, `sigil/machine`, `@sigil/kit`

Machines are [`effect-machine`](https://github.com/cevr/effect-machine) machines; `Machine` always means its
module. `sigil/machine` only adds the renderer side.

| Term                           | Meaning                                                                                                                                                                                                                                                                                                                                      | Code                                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **machine**                    | A statechart: Schema states and events, transitions, and work owned by states. The only writer of app state. No renderer.                                                                                                                                                                                                                    | `Machine.make({ state, event, initial })` (effect-machine)                                                     |
| **value machine**              | A machine of one value and the events that change it, applied by a pure `update`; its state is `Idle`. With `run`, it also holds the work that uses the value: `Idle`, `Running` (edits and `run` ignored), `Done` (`result`) or `Failed` (`error`), each with `value`. One of the two ways to write a machine; the other is `Machine.make`. | `valueMachine({ value, initial, events, update, run })`, `machine.events.X(…)`, `machine.run`, `machine.reset` |
| **state / event**              | Schema tagged unions; data lives in the state that has it.                                                                                                                                                                                                                                                                                   | `State({ … })`, `Event({ … })`                                                                                 |
| **transition**                 | A handler from (state, event) to the next state.                                                                                                                                                                                                                                                                                             | `.on(State.X, Event.Y, …)`, `.onAny(…)`                                                                        |
| **state work**                 | Effects owned by a state and interrupted when it is left: long-running work, a task that sends a result event (work the user causes, such as a save), a timeout.                                                                                                                                                                             | `.spawn`, `.task`, `.timeout`                                                                                  |
| **actor**                      | A running machine.                                                                                                                                                                                                                                                                                                                           | `Machine.spawn`, `ActorRef`, `actor.client` (synchronous `send`, `getSnapshot`, `subscribe`)                   |
| **simulate**                   | Runs events through transitions only, for tests.                                                                                                                                                                                                                                                                                             | `simulate(machine, events)`                                                                                    |
| **elements**                   | The Effect service holding stable DOM ids and lookup for one actor's parts.                                                                                                                                                                                                                                                                  | `Elements`, `makeElements`, `elements.id("trigger")`, `.get("content")`                                        |
| **handle**                     | The renderer-neutral face of an actor that `connect` reads; each renderer makes its `state()` reactive its own way. sigil's also has `select` and `project`.                                                                                                                                                                                 | `Handle`, `MachineHandle`, `yield* useMachine(machine)`                                                        |
| **setup**                      | A kit component's `{ name, input, provide }` for any renderer's `useMachine`: the machine's input and its options service.                                                                                                                                                                                                                   | `Dialog.setup({ … })`, `Tabs.setup({ … })`                                                                     |
| **options service**            | A kit component's per-instance configuration, read by its machine as a service.                                                                                                                                                                                                                                                              | `DialogOptions`, `TabsOptions`                                                                                 |
| **controlled prop**            | A prop the parent owns; the renderer sends the matching event when it changes.                                                                                                                                                                                                                                                               | `Dialog.follow(open)`                                                                                          |
| **anatomy / part**             | The named pieces of a component, stamped `data-component` / `data-part`.                                                                                                                                                                                                                                                                     | `anatomy("dialog", ["trigger", …])`                                                                            |
| **connect / API / part props** | `connect(handle)` returns the component's API: values, commands, and one function per part that returns its props.                                                                                                                                                                                                                           | `Dialog.connect(handle, setup).trigger()`                                                                      |

## Router — `sigil/router`

| Term                           | Meaning                                                                                                                                               | Code                                                       |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| **route**                      | One node of the route tree. A route with children is a **layout** and renders an `Outlet`; a route without a path is **pathless**.                    | `Route.make(parent, { … })`                                |
| **root route**                 | The top of the tree: the app shell.                                                                                                                   | `Route.root({ … })`                                        |
| **params / search**            | Path params and search params, each field decoded with a Schema; search values with a default are left out of URLs.                                   | `params: { id: Schema.NumberFromString }`                  |
| **route context**              | The record `beforeLoad` returns, merged down the branch.                                                                                              | `context` in `beforeLoad`/`loader`, `match.context()`      |
| **beforeLoad**                 | An Effect run parent to child on every navigation; it can redirect, fail with not found, or extend the route context.                                 | `beforeLoad: (args) => …`                                  |
| **loader**                     | An Effect that loads a route's data; all loaders of a navigation run in parallel.                                                                     | `loader: (args) => …`                                      |
| **reactivity keys**            | The keys a loader reads; invalidating one through Effect's `Reactivity` reloads that loader in place. Typed by `Route.keys`.                          | `reactivityKeys: ({ params }) => [key("note", params.id)]` |
| **refreshing**                 | A shown match reloading in the background; its data stays. A failed reload keeps it and sets the refresh error.                                       | `match.refreshing()`, `match.refreshError()`               |
| **query**                      | A named lookup cached by argument and shared by loaders and components; its keys reload it.                                                           | `Query.make`, `query.get`, `yield* query.use(arg)`         |
| **optimistic update**          | A change shown before its write finishes: state of the machine whose `.task` writes it, dropped by the failure event's transition.                    | `.task(State.Saving, …, { onFailure })`                    |
| **live channel**               | Server-sent events carrying the reactivity keys each server write invalidated.                                                                        | `Live.route`, `follow`                                     |
| **router state**               | Loader results encoded with each route's `schema`, sent from the server: in the first page, or a single-flight write's response.                      | `RouterState`, `router.dehydrate`, `router.apply`          |
| **cross-tab invalidation**     | Keys invalidated in one tab are invalidated in every tab of the app.                                                                                  | `layerCrossTab()`                                          |
| **single-flight write**        | A write whose response carries the new data of the loaders it invalidated.                                                                            | `singleFlight`                                             |
| **outbox**                     | Writes saved on the device first, then sent in order with an idempotency key, retried until sent; a refused one becomes a **dead letter**.            | `Outbox.make`, `add`, `pending`, `dead`                    |
| **loaderDeps**                 | The search fields a loader depends on; they are part of the match id.                                                                                 | `loaderDeps: ({ search }) => …`                            |
| **match**                      | One route of the current branch with its params, search, data and status. Kept while its **match id** (route, own params, loaderDeps) stays the same. | `Match`                                                    |
| **page**                       | What a route renders: a function of its match handle, or a lazily loaded one. A route with no page renders its children.                              | `Route.page(route, (match) => …)`, `Route.lazy`            |
| **match handle**               | The typed accessors of one match that its page receives: `data`, `params`, `search`, `context`, `setSearch`. Pass it down as a prop.                  | `MatchHandle<typeof route>`                                |
| **router**                     | Runs navigations: matching, beforeLoad, loaders, cache, pending UI. Requires the services of every page and loader.                                   | `Router.layer({ root, pages })`, `yield* Router`           |
| **history**                    | Where the URL lives: the browser or memory.                                                                                                           | `History.layerBrowser`, `History.layerMemory(url)`         |
| **preload**                    | Loading a route before navigating; on hover/focus after 50 ms by default.                                                                             | `router.preload(href)`, `Link`                             |
| **pending**                    | A navigation still loading; the old page stays until `pendingMs`, then the pending component shows.                                                   | `router.pending`                                           |
| **redirect / not found**       | Failures a beforeLoad or loader returns to send the user elsewhere or show the nearest not-found component.                                           | `Route.redirect(href)`, `Route.notFound()`                 |
| **Outlet / Link / RouterView** | Where a layout draws its child; a typed preloading link; the root of a routed app.                                                                    |                                                            |

## Event log — `sigil/log`, `sigil/devtools`

| Term          | Meaning                                                                                                                                                | Code                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| **event log** | One ordered list of what the app did: navigations, loaders, reloads, invalidations, machine transitions, diagnostics, each with its Effect span's ids. | `EventLog.layer()`, `note(kind, name, detail)`       |
| **devtools**  | The Node side of the event log: takes the entries pages send and answers agents through an MCP server.                                                 | `Devtools.layer({ path })`, `EventLog.layerRemote()` |

## Adapters

| Term        | Meaning                                                                                                              | Code                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **adapter** | A package that renders sigil views on another host, or lets another framework run sigil machines and read accessors. | `@sigil/terminal`, `@sigil/react`, `@sigil/effect-ui` |
| **island**  | A sigil view mounted inside another framework's component.                                                           | `Island.make` (effect/ui)                             |

## Styling — `@sigil/design`

| Term                  | Meaning                                                                                                       | Code                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| **design token**      | A named value of the design system, in a group: a palette color, a spacing step, a radius.                    | `spacing.lg`, `colors.$cyan-400`       |
| **role**              | A semantic color token named by intent; its value changes with the theme. Color properties accept only roles. | `text`, `muted`, `panel`, `ok`         |
| **preset**            | The design system as data: tokens, roles, conditions, and which properties accept which tokens.               | `preset` (yumcss `define.preset`)      |
| **css instance**      | The function bound to the preset that turns a typed style object into a class string.                         | `css.class({ … })`                     |
| **atomic class**      | One class per (condition, property, value), shared by every element that uses it; written at build time.      | `design()` (Vite plugin), `yumcss:css` |
| **design vocabulary** | yumcss's host-neutral style objects (`$frame`, `$layout`, `$text`), lowered to CSS or to terminal props.      | `box(...)`, `text(...)`                |
| **style backend**     | What lowers the design vocabulary for one host: CSS on the web, `@sigil/terminal` props in a terminal.        | `@sigil/design/terminal`               |

## Retired words

`check-docs.mjs` rejects these outside `docs/research/` (research describes other products in their own words).

| Retired                                                     | Use                                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| `renderSync`                                                | `renderUnsafe`                                                              |
| `startSync`, `startUnsafe`, `Machine.start` (sigil)         | `useMachine`, or effect-machine's `Machine.spawn`                           |
| `mountScoped`                                               | `mount` (Effect)                                                            |
| `root(` from `sigil/signal`                                 | `owner(`                                                                    |
| `contextKey`, `ContextKey`, `provideContext`, `readContext` | `provideService(view, Tag, service)`                                        |
| `MachineScope`, a machine's `scope`, `Machine.Elements`     | `Elements`, `elements`                                                      |
| `Machine.Service`, `Machine.Actor`, a machine's `service`   | effect-machine `ActorRef`, `handle.actor`                                   |
| `Machine.Handle`, `Machine.anatomy`                         | `Handle`, `anatomy` from `sigil/machine`                                    |
| `sync:`, `reconcile:`, `setProps`                           | a controlled prop sends an event                                            |
| `Machine.transition`                                        | `simulate`                                                                  |
| `Ctx`, `TransitionCtx`, `StateArgs`, `TransitionArgs`       | effect-machine handler contexts                                             |
| `RouteApi`                                                  | `MatchHandle`                                                               |
| `data-scope`                                                | `data-component`                                                            |
| `useService(Tag)`                                           | `yield* Tag` in a component body                                            |
| `useMatch(route)`                                           | the match a page receives: `Route.page(route, (match) => …)`                |
| `fork(effect)` (sigil)                                      | `yield* Effect.forkScoped(effect)` in a component body                      |
| `services()`, `ServicesKey`                                 | the services in a view's type, `R` of `View<Tag, E, R>`                     |
| `injectionKey`, `provide` / `inject` (sigil)                | `provideService(view, Tag, service)`, `yield* Tag`                          |
| `useRouter()`, `usePending()`, `RouterProvider`             | `yield* Router`, `router.pending`, `provideService`                         |
| `History.browser()`, `History.memory(url)`                  | `History.layerBrowser`, `History.layerMemory(url)`                          |
| `RouterView({ router })`                                    | `RouterView()` with the `Router` service                                    |
| `signal(`, `batch(`, `Signal` from `sigil/signal`           | a machine's state, read with `handle.select` / `handle.project`             |
| `action(`, `ActionMode`                                     | a state's `.task` in a machine                                              |
| `optimistic(`                                               | machine state dropped by the failure event's transition                     |
| `taskMachine`, `TaskMachine`, `TaskState`, `TaskEvent`      | `valueMachine` with `run`, `WorkingValueMachine`, `ValueState`, `WorkEvent` |
