# sigil

An Effect frontend framework:

- **Machines are the only writers of app state** (`sigil/machine`, an API taken from [effect-machine](https://github.com/cevr/effect-machine)'s, run by sigil's own actor):
  an event changes state through a transition, and work the user causes belongs to a state and is interrupted
  when it is left. Component behaviour is split from markup like zag-js / Ark UI: a machine plus `connect` that
  returns renderer-neutral bindings, which each host (DOM, React, React Native, terminal) normalizes; the
  machine reaches the platform only through its host's effects.
- **Fine-grained updates, no virtual DOM.** Views read a machine through `select` and `project`, over a signal
  engine: a function prop updates one text node or attribute, and renaming row 500 of 10,000 writes one text node.
- **A layout router on Effect's HttpRouter matcher**: a route tree with layouts and `<Outlet/>`,
  `beforeLoad` as middleware, loaders in parallel, Schema-typed params and search, intent preloading,
  stale-while-revalidate caching and pending UI, every navigation one interruptible fiber.
- **Effect for everything async**: loaders, guards and machine work are Effects with typed errors,
  services from one Layer, and cancellation by fiber interruption. A missing service or an unhandled typed
  failure is a compile error.
- **Server and live data**: server rendering with hydration (`sigil/server`, `start`, `sigil({ server })`),
  server functions on Effect RPC whose forms work without JavaScript (`sigil/fn`), queries shared by loaders and
  components, live reloads over server-sent events and across tabs, an outbox for offline writes, and one event
  log that agents read over MCP (`sigil/devtools`).

- **Rendering is a port.** Views are host-independent; hosts exist for the DOM, strings/trees (SSR) and the
  terminal, and bindings let React and effect/ui drive the same machines. The default syntax is a typed builder
  (`h.ul(h.li(...))`, where `ul` only accepts `li`); JSX is optional (`@sigil/jsx`).

```ts
// A machine holds the state; an event changes it. Clicking rewrites one text node.
const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  on: { Increment: (count) => count + 1 },
})
const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send.Increment() },
      "clicked ",
      handle.value,
      " times",
    )
  }),
)

// A component body can be an Effect. Its services become the view's type,
// so `render` does not compile until every one of them is provided.
const Title = component(() =>
  Effect.gen(function* () {
    const notes = yield* Notes
    return h.h1(notes.title)
  }),
)

// A page only receives its own route's typed match.
const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) => Notes.use((notes) => notes.get(params.id)),
})
const pages = [Route.page(noteRoute, (match) => h.h1(() => match.data().title))]

// The app is a Layer: closing it disposes the UI and interrupts every fiber.
const App = Layer.effectDiscard(render(RouterView(), document.body)).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Notes.layer]),
)
```

## Compared

✅ yes · ❌ no · 🟡 partly, or not sure (see the note)

|                                                  | effect/ui | TanStack Start | Solid (SolidStart) | sigil |
| ------------------------------------------------ | :-------: | :------------: | :----------------: | :---: |
| Fine-grained updates                             |    ❌     |       ❌       |         ✅         |  ✅   |
| SSR + hydration                                  |    ✅     |       ✅       |         ✅         |  ✅   |
| Streaming SSR                                    |    ❌     |       ✅       |         ✅         |  ✅   |
| Layout router                                    |    ❌     |       ✅       |         ✅         |  ✅   |
| Loaders before render                            |    ❌     |       ✅       |         ✅         |  ✅   |
| Deferred loader data                             |    ❌     |       ✅       |        🟡¹         |  ✅   |
| Typed params and search                          |    ✅     |       ✅       |         ✅         |  ✅   |
| Hover preloading                                 |    ✅     |       ✅       |         ✅         |  ✅   |
| Navigation blocking                              |    ✅     |       ✅       |         ✅         |  ✅   |
| Server functions, forms without JS               |    ❌²    |       ✅       |         ✅         |  ✅   |
| Typed errors                                     |    ✅     |       ❌       |         ❌         |  ✅   |
| Compile-time dependency check                    |    ✅     |       ❌       |         ❌         |  ✅   |
| Typed context                                    |    ✅³    |       ❌       |         ❌         |  ✅   |
| Typed composition                                |    ❌     |       ❌       |         ❌         |  ✅   |
| End-to-end cancellation                          |    🟡⁴    |      🟡⁵       |         ❌         |  ✅   |
| Double-submit guard                              |    🟡⁶    |       ❌       |         ❌         |  ✅   |
| Statecharts                                      |    ❌     |       ❌       |         ❌         |  ✅   |
| Time travel and replay                           |    ✅     |       ❌       |         ❌         |  ✅   |
| W3C-tested accessible components                 |    🟡⁷    |       ❌       |         ❌         |  ✅   |
| Components on every host                         |    🟡⁸    |       ❌       |         ❌         |  ✅   |
| One design system: web, canvas, terminal, native |    ❌     |       ❌       |         ❌         |  ✅   |
| Renderer adapters                                |    ✅     |       ❌       |         ✅         |  ✅   |
| App tests at unit speed                          |    ✅     |       ❌       |         ❌         |  ✅   |
| Property tests from types                        |    ✅     |       ❌       |         ❌         |  ✅   |
| Live queries                                     |    🟡⁹    |       ❌       |        ✅¹⁰        |  ✅   |
| Typed connection status                          |   🟡¹¹    |      🟡⁶       |        ✅¹⁰        |  ✅   |
| Cross-tab sync                                   |    🟡⁶    |      🟡¹²      |        🟡⁶         |  ✅   |
| Offline-first writes                             |    🟡⁶    |      🟡¹²      |        🟡⁶         |  ✅   |
| Typed ports                                      |    🟡⁶    |       ❌       |         ❌         |  ✅   |
| Error codes with the fix                         |   🟡¹³    |       ❌       |         ✅         |  ✅   |
| Event log for AI agents (MCP)                    |    ✅     |       ❌       |         ❌         |  ✅   |
| WebMCP tools                                     |   ✅¹⁴    |       ❌       |         ❌         |  ✅   |
| In-page devtools                                 |    ✅     |       ✅       |         ✅         |  ✅   |
| Hot module replacement                           |   ✅¹⁵    |       ✅       |         ✅         |  ✅   |

1. Async reads under a `<Loading>` boundary render as they arrive; no loader-level defer.
2. No server functions; its router turns a GET form into a navigation.
3. Layers per component, checked at compile time.
4. Fibers are interrupted in the browser; whether the server handler stops too is not checked.
5. Loaders get an `AbortSignal`; server functions and other async work don't.
6. Not found in its docs or source; not ruled out.
7. Has a headless kit; not seen tested against the W3C ARIA patterns.
8. Hosts for the browser, server, tests, a terminal (OpenTUI) and React Native; its kit's parts are seen only
   on the DOM (the native host has its own controls).
9. Queries reload on Effect `Reactivity` keys; a stream query can be one from the server, by hand.
10. `liveQuery` in `@solidjs/router` 2: a keyed query over a server stream, with a `status()` read
    (`connecting`, `connected`, `reconnecting`, `closed`).
11. A stream query can mark itself `reconnecting`; no other status.
12. Not in TanStack Start itself; TanStack Query's add-ons cover part of it.
13. Names some router diagnostics; not a code and a fix for every error.
14. Experimental, in `@effect/ui-devtools`: its devtools tools registered in the page.
15. `@effect/ui-devtools`' Vite plugin: compatible component edits redraw in place, others reload and restore
    each root's Model.

## Examples

Each runs with `pnpm -F @sigil/example-<name> dev` (the terminal app with `start`); `pnpm test` runs their tests.

| App                                       | What it shows                                                                               | Ported from                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [notes](examples/notes)                   | the demo: server-rendered, lazy routes, kit Dialog and Tabs, time travel, WebMCP            | —                                                                                        |
| [todos](examples/todos)                   | a server-rendered todo list saved through server functions; its form works without JS       | —                                                                                        |
| [dashboard](examples/dashboard)           | live prices over a port (`Port.serve`), a type-ahead search that interrupts the last one    | —                                                                                        |
| [terminal](examples/terminal)             | the kit's Tabs and the design system on the terminal host                                   | —                                                                                        |
| [react-kit](examples/react-kit)           | the kit's machines driven by React 19                                                       | —                                                                                        |
| [effect-ui-kit](examples/effect-ui-kit)   | an effect/ui app with a sigil island                                                        | —                                                                                        |
| [todomvc](examples/todomvc)               | the TodoMVC spec, server-rendered, six server functions with no-JS forms                    | SolidStart `apps/fixtures/todomvc`                                                       |
| [solid-notes](examples/solid-notes)       | a notes editor with a live Markdown preview, writes that end in a navigation                | SolidStart `apps/fixtures/notes`                                                         |
| [hackernews](examples/hackernews)         | five feeds, nested threads and users, server-rendered, data loaded on hover                 | Solid 2 `examples/hackernews` and SolidStart `apps/fixtures/hackernews`                  |
| [board](examples/board)                   | a shared kanban board: optimistic writes, other people's moves live, keyboard moves         | Solid 2 `examples/board`                                                                 |
| [chat](examples/chat)                     | threads and a streamed reply over a port, Stop and Retry                                    | Solid 2 `examples/chat` and `examples/chat-client`                                       |
| [kitchen-sink](examples/kitchen-sink)     | layouts, guards, search in the URL, deferred data, navigation blocking                      | TanStack Router `examples/solid/kitchen-sink` (and its blocking, deferred-data examples) |
| [from-effect-ui](examples/from-effect-ui) | counter, counters, uploads, snake, file preview and auth, with their Story/Scene/Play tests | effect/ui `examples/ui`                                                                  |

## Read

The website, **https://neolectron.github.io/sigil/**, has all of this, with the comparisons as tables and charts
and the same apps side by side in four stacks (built by `pnpm site`).

- [docs/guide/](docs/guide/README.md): one short page per concept, with snippets that run as tests.
- [docs/glossary.md](docs/glossary.md): the words sigil uses, in code and docs.
- [docs/design.md](docs/design.md): how it works, the navigation lifecycle, the defaults, next steps.
- [docs/comparison.md](docs/comparison.md): charts of what comes from Effect UI, TanStack Router, Solid,
  Effect Atom, zag-js and others.
- [docs/adapters/](docs/adapters/README.md): renderers and bindings, with a comparison matrix.
- [docs/styling.md](docs/styling.md): one typed design system (`@sigil/style`, yumcss) drawn as build-time
  atomic CSS, terminal props and React Native styles; sizes and limits.
- [docs/vs-effect-ui.md](docs/vs-effect-ui.md): sigil and effect/ui measured on the same apps.
- [docs/dx.md](docs/dx.md): developer experience in four stacks: feedback loop, errors, observability.
- [docs/performance.md](docs/performance.md): DOM and bundle benchmarks, what makes it fast.
- [docs/research/](docs/research/): the research behind it, with source references.

## Layout

| Path                         | What                                                                                                                                                              |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/sigil/src/signal`  | the signal engine and owners; `fromStream` (an Effect)                                                                                                            |
| `packages/sigil/src/dom`     | DOM host, typed `h` builder, `render` (requires the view's services)                                                                                              |
| `packages/sigil/src/machine` | machines (`Machine.make`, `State`, `Event`, `valueMachine`), their actor, `Actor.make`, `useMachine`: senders, `select`, `project`, `can`, `Elements`; `simulate` |
| `packages/sigil/src/router`  | `Route`, `Route.page`, `Router`, `History`, `Link`, `Outlet`                                                                                                      |
| `packages/sigil/src/server`  | `renderDocument`, `renderPage`, `serverFns`, `singleFlight`, the live channel                                                                                     |
| `packages/sigil/src/fn`      | server functions: `ServerFn.make`, `layerClient`, `fn.form`                                                                                                       |
| `packages/sigil/AGENTS.md`   | the whole public API on one page, with the error codes                                                                                                            |
| `forbidden/`                 | mistakes that must not compile, checked by `scripts/proofs.ts`                                                                                                    |
| `packages/kit/src`           | `Dialog`, `Tabs` machines + `connect`; their WAI-ARIA tables in `docs/kit/`                                                                                       |
| `packages/style/src`         | `@sigil/style`: the design system, its web, terminal and native backends                                                                                          |
| `packages/design/src`        | the examples' design system, built on `@sigil/style`                                                                                                              |
| `examples/`                  | the example apps (see Examples)                                                                                                                                   |

## Install

Each push to `main` and each pull request publishes the packages, built to JS and declarations, to
[pkg.pr.new](https://github.com/stackblitz-labs/pkg.pr.new): `sigil` and `@sigil/*`, with their dependencies on
each other pinned to the same commit. Install them by commit (short SHA), pull request number or `main`:

```sh
pnpm add effect \
  https://pkg.pr.new/neolectron/sigil/sigil@<sha> \
  https://pkg.pr.new/neolectron/sigil/@sigil/vite@<sha>
```

Add `@sigil/jsx`, `@sigil/style`, `@sigil/kit` and the others the same way. Node loads `@sigil/vite` from
`vite.config.ts`, and `tsc` with `skipLibCheck` reads only their declarations. `pnpm check:pack` packs every
package and installs the tarballs into an app outside the repo to check exactly that.

## Run

```sh
nix develop -c pnpm install
nix develop -c pnpm dev      # the notes example
nix develop -c pnpm test     # vitest + happy-dom
nix develop -c pnpm check    # build, tsc (Effect diagnostics), oxlint, prettier, docs, proofs
nix develop -c pnpm size     # bundle sizes; pnpm bench:memory, bench:leaks, browser:kit, browser:webmcp in Chrome
# DOM bench against vanilla, Solid, effect/ui and React: see docs/performance.md
```
