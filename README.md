# sigil

An Effect frontend framework:

- **Machines are the only writers of app state** ([effect-machine](https://github.com/cevr/effect-machine)):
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
- **Server and live data**: server rendering with hydration (`sigil/server`), queries shared by loaders and
  components, live reloads over server-sent events and across tabs, an outbox for offline writes, and one event
  log that agents read over MCP (`sigil/devtools`).

- **Rendering is a port.** Views are host-independent; hosts exist for the DOM, strings/trees (SSR) and the
  terminal, and bindings let React and effect/ui drive the same machines. The default syntax is a typed builder
  (`h.ul(h.li(...))`, where `ul` only accepts `li`); JSX is optional (`@sigil/jsx`).

```ts
// A machine holds the state; an event changes it. Clicking rewrites one text node.
const counter = valueMachine({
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
  params: { id: Schema.NumberFromString },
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

|                                                                  | effect/ui | TanStack Start | Solid (SolidStart) | sigil |
| ---------------------------------------------------------------- | :-------: | :------------: | :----------------: | :---: |
| Fine-grained updates (no virtual DOM)                            |    ❌     |       ❌       |         ✅         |  ✅   |
| Server rendering with hydration                                  |    ✅     |       ✅       |         ✅         |  ✅   |
| Streaming server rendering                                       |    ❌     |       ✅       |         ✅         |  ❌   |
| Layout router (nested routes, outlets)                           |    ❌     |       ✅       |         ✅         |  ✅   |
| Route loaders before render                                      |    ❌     |       ✅       |         ✅         |  ✅   |
| Typed route params and search                                    |    ✅     |       ✅       |         ✅         |  ✅   |
| Preloading on hover                                              |    ✅     |       ✅       |         ✅         |  ✅   |
| Typed errors                                                     |    ✅     |       ❌       |         ❌         |  ✅   |
| Missing dependencies caught at compile time                      |    ✅     |       ❌       |         ❌         |  ✅   |
| End-to-end cancellation (leaving a page stops the server work)   |    🟡¹    |      🟡²       |         ❌         |  ✅   |
| Typed composition (which children a component accepts)           |    ❌     |       ❌       |         ❌         |  ✅   |
| Replayable sessions (time travel)                                |    ✅     |       ❌       |         ❌         |  ✅   |
| Statecharts for component state                                  |    ❌     |       ❌       |         ❌         |  ✅   |
| Headless accessible components                                   |    ✅     |       ❌       |         ❌         |  ✅   |
| One typed design system for web, terminal and React Native hosts |    ❌     |       ❌       |         ❌         |  ✅   |
| Renderer adapters (DOM, server, terminal, other UI libs)         |    ✅     |       ❌       |         ✅         |  ✅   |
| Testable without a browser                                       |    ✅     |       ❌       |         ❌         |  ✅   |
| Live queries (the server pushes changes)                         |    🟡³    |       ❌       |         ❌         |  ✅   |
| Cross-tab sync                                                   |    🟡⁴    |      🟡⁵       |        🟡⁴         |  ✅   |
| Offline-first writes                                             |    🟡⁴    |      🟡⁵       |        🟡⁴         |  ✅   |
| Event log readable by AI agents (MCP)                            |    ✅     |       ❌       |         ❌         |  ✅   |
| WebMCP tools for every action                                    |    🟡⁴    |       ❌       |         ❌         |  ✅   |
| In-page devtools                                                 |    ✅     |       ✅       |         ✅         |  ❌   |
| Hot module replacement                                           |    ❌     |       ✅       |         ✅         |  ❌   |

1. Fibers are interrupted in the browser; whether the server handler stops too is not checked.
2. Loaders get an `AbortSignal`; server functions and the rest of the app's async work don't.
3. Queries reload on Effect `Reactivity` keys; no channel from the server to the browser was found.
4. Not found in its docs or source; not ruled out.
5. Not in TanStack Start itself; TanStack Query's add-ons (broadcast, persisted mutations) cover part of it.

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

| Path                         | What                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `packages/sigil/src/signal`  | the signal engine and owners; `resource`, `fromStream` (Effects)                                 |
| `packages/sigil/src/dom`     | DOM host, typed `h` builder, `render` (requires the view's services)                             |
| `packages/sigil/src/machine` | `useMachine` for effect-machine actors: senders, `select`, `project`, `Elements`; `valueMachine` |
| `packages/sigil/src/router`  | `Route`, `Route.page`, `Router`, `History`, `Link`, `Outlet`                                     |
| `packages/sigil/src/server`  | `renderPage`, `singleFlight`, the live channel                                                   |
| `packages/sigil/AGENTS.md`   | the whole public API on one page, with the error codes                                           |
| `forbidden/`                 | mistakes that must not compile, checked by `scripts/proofs.ts`                                   |
| `packages/kit/src`           | `Dialog`, `Tabs` machines + `connect`; their WAI-ARIA tables in `docs/kit/`                      |
| `packages/style/src`         | `@sigil/style`: the design system, its web, terminal and native backends                         |
| `packages/design/src`        | the examples' design system, built on `@sigil/style`                                             |
| `examples/notes`             | the demo app                                                                                     |

## Run

```sh
nix develop -c pnpm install
nix develop -c pnpm dev      # the notes example
nix develop -c pnpm test     # vitest + happy-dom
nix develop -c pnpm check    # build, tsc (Effect diagnostics), oxlint, prettier, docs, proofs
nix develop -c pnpm size     # bundle sizes; pnpm bench:memory, bench:leaks, browser:kit, browser:webmcp in Chrome
# DOM bench against vanilla, Solid, effect/ui and React: see docs/performance.md
```
