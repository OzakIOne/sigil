# Findings log

> A dated log: each entry describes the code as of its date, not the code today. The current design is in [design.md](design.md).

A running log of what building sigil taught us, about other products and about sigil itself. Newest first.
Evidence lives in the linked code, tests and research files.

## 2026-12-11 — missing services and foreign route data are type errors

- **Views carry their services.** `View<Tag, R>`: a component body may be an Effect (`yield* Notes`), and its
  services flow up through `h` children to `render`/`mount`, which require them. The old hooks that read
  services at runtime are gone; `resource`, `action`, `fromStream`, `useMachine` and `sse` are Effects yielded in a body.
- **Pages receive their own match.** `Route.page(route, (match) => …)` replaces `component:` and the hook that
  looked a route up at runtime, so
  a page cannot read another route's data. `Router.make({ pages })` is an Effect that requires every page's and
  loader's services; a route that loads data without a page at or below it throws at startup, so no loader
  escapes the check.
- **JSX cannot carry requirements**, so JSX accepts only service-free components: read services in the page or
  component body and pass values down.
- The "read once" mistake (`h.p(count())` instead of `h.p(count)`) is still silent: it is a valid static child.

## 2026-12-10 — four-way comparison, DX study

- **Measured against Solid 2 and TanStack Router + React too** ([comparison.md](comparison.md)). Solid wins
  raw create speed, heap and the smallest routed app (22 kB vs sigil's 38 kB); sigil wins select, counter
  bundle (2.6 kB) and click-to-render after hover (3 ms; it is the only stack that preloads on hover by
  default). All four write one text node per click.
- **DX** ([dx.md](dx.md), [dx.html](dx.html), `pnpm dx`): sigil has the smallest API and the only content-model
  type check, but no HMR, scaffold or devtools, and a read-once signal (`{count()}`) still fails silently.
  Error messages for four common mistakes now name the fix; `packages/sigil/AGENTS.md` is an API page for
  agents, kept complete by a test.
- **Bug found by the type probes:** `Link({ to })` compiled without the route's required `params`
  (`[options] extends [options?: infer O]` is true for a required tuple). Fixed with `[] extends HrefArgs`;
  a `@ts-expect-error` test fails on the old type.

## 2026-12-10 — measured against effect/ui, server-sent events

- **Both frameworks write only the changed text node.** The difference is upstream of the DOM: sigil re-runs one
  accessor, effect/ui re-runs one to four `view`s and diffs (5× the CPU when a counter sits beside a 1000-item
  list). effect/ui wins on heap per bound node, server render speed, hydration, and compile-time service
  checks. Full table: [vs-effect-ui.md](vs-effect-ui.md).
- **`sigil/sse`**: a Schema-typed server-sent event stream as a signal or a Stream. The dashboard now takes its
  prices from a real SSE endpoint; 3 DOM mutations per event.
- **Effect's `Sse.decode*` treats `retry:` as a failure**, which drops a spec-following connection after its
  first event. Found by the browser check, not by unit tests with hand-written bodies: the fake server never
  sent `retry:` first.

## 2026-12-10 — effect-machine replaces sigil's interpreter

- **One machine library, not two.** Machines are now `effect-machine` 0.32.2 (cevr): Schema states and
  events, state-owned work (`.spawn`, `.task`, `.timeout`) interrupted on exit, `simulate` for tests, and a
  synchronous `actor.client` for renderers. sigil's own interpreter (about 340 lines) is gone; `sigil/machine`
  keeps the renderer side: `useMachine`, `Handle`, the `Elements` service and `anatomy`.
- **Per-instance configuration became services.** effect-machine handlers see only the state and the event,
  so a dialog's `modal` or `autoCloseMs` is an options service provided at spawn, and DOM ids are the
  `Elements` service. Each kit component exports `setup(input)`, the `{ input, provide }` every renderer's
  `useMachine` takes.
- **Controlled props are events.** The old `reconcile` hook is gone: a renderer sends `Dialog.follow(open)`
  when its prop changes.
- **The effect/ui Schema duplication disappeared**: kit states and events are Schemas now.
- **Stopping is asynchronous.** Unlike the old interpreter, `actor.client.stop()` interrupts the state's work
  a moment after the owner is disposed. `Effect.runSync(actor.stop)` fails (the stop is genuinely async).
- Picked `effect-machine` (the npm package of that name) over `@typeonce/effect-machine`: both target Effect 4;
  cevr's has the synchronous client and per-entry ownership of task results the UI needs, and flat states
  cover every kit component.

## 2026-12-10 — HttpRouter size corrected, Vite plugin

- **The "169 KB" HttpRouter figure was wrong.** It came from an esbuild build that did not tree-shake Effect's
  namespace re-exports, and it was repeated in design.md and comparison.md without being checked. Built by
  Vite, a client-side HttpRouter app is 37.5 kB gzip, the same as a whole sigil routed app (37.2 kB). Lesson:
  measure sizes with the bundler apps actually use, in a reproducible script (`pnpm size`).
- **Two tree-shaking settings save 4–9%** on the example apps (`propertyReadSideEffects` and
  `unknownGlobalSideEffects` off), safe because Effect and sigil do nothing on property or global reads.
  `@sigil/vite` sets them, with the dedupe and JSX config the examples used to copy.
- **Dev mode needed nothing**: no dependency re-optimisation reloads, about 500 ms to first render.

## 2026-12-10 — glossary and guide

- **Three words meant several things.** "context" was the owner tree's values, Effect's services and the
  router's beforeLoad record; "scope" was an Effect Scope and a machine's element ids; "service" was an Effect
  service and a running machine. Now: provide/inject, services, route context; Scope, elements; service,
  actor. See [glossary.md](glossary.md).
- **One suffix for one rule.** The synchronous render, start and mount functions (they used a `Sync`
  suffix or none) are now `renderUnsafe`/`mountUnsafe` (and then the machine start): outside Effect, returns dispose,
  matching Effect's `makeUnsafe`. The plain names are scoped Effects.
- **Writing the guide found two API flaws**: the old interpreter's pure transition function inferred the event
  type from its argument instead of the machine (fixed with `NoInfer`, then superseded by effect-machine), and
  components without props had to be called `Outlet(undefined)` (now `Outlet()`).
- **The docs are checked**: guide blocks must be copied from snippet tests, and retired words fail
  `pnpm check`. Proven by changing one snippet line and watching the check fail.

## 2026-12-10 — performance pass

See [performance.md](performance.md). In short: swap 39.7 → 4.4 ms (LIS moves), select 0.8 → 0.1 ms
(`selector`), 4 000 fewer DOM nodes for 1k rows (no markers around text or single-element rows), heap
6.1 → 5.3 MB (shared event listener), and a signals-only app is 3.0 kB gzip instead of 5.8 kB because it no
longer pulls Effect in. sigil is now within ~15% of hand-written DOM and ahead of React 19 on time. A
shared-prototype signal was tried and reverted: V8 made the graph 35% slower. Lesson: the first bundle
attribution read a stale sourcemap; always clear `dist` before attributing.

## 2026-12-10 — renderers as a port, the builder, adapters

### About sigil

- **The renderer was already almost a port.** Owners, `watch`, `fork`/`resource`/`action` and machines never
  touched the DOM. Only the region, `For` and `element` code did, through ten operations. Pulling them out into
  `Host` ([render/view.ts](../packages/sigil/src/render/view.ts)) changed no test: 27 passed before and after.
- **Views no longer know their host.** A `View` is `{ build }`; the host comes from `withHost` while building and
  is captured by each region and list for later updates. The same `App()` renders to the DOM
  ([dom/host.ts](../packages/sigil/src/dom/host.ts)), to an HTML string or an in-memory tree
  ([tree/host.ts](../packages/sigil/src/tree/host.ts)), or to a terminal (`@sigil/terminal`). Server
  rendering fell out of the tree host for free: `renderToString(view)`.
- **The builder types what JSX cannot.** `View<"li">` carries its root tag, and a per-tag content model says
  `ul` takes only `li`, `tr` only `td | th`, `input` nothing. `For`, `Show` and `component` keep the tag of what
  they return, so a component returning `h.li(...)` fits in a list. These checks are `@ts-expect-error` lines in
  [builder.test.ts](../packages/sigil/test/builder.test.ts), so they are enforced by `tsc`. JSX cannot do this:
  every JSX expression has the single type `JSX.Element` (TypeScript issues #14729 and #21699 are still open;
  [research](research/renderers-and-bindings.md)).
- **JSX is now an adapter, not the API.** `@sigil/jsx` is a 50-line `jsxImportSource` that produces the same
  Views. The notes example still uses it; the todos and dashboard examples use only `h`.
- **Components must be lazy.** With JSX the runtime called components when building. With plain function calls,
  `App()` would run before any owner exists, so `useMachine` or `inject` would fail. `component(fn)` defers
  `fn` to build time, under the inserting owner. The router's `Link` and `Outlet` became `component`s too.
- **`Show` needed separate types for its two branches**, otherwise TypeScript inferred the branch type from
  `fallback` and rejected a different `children` tag.
- **Fine-grained updates are measurable.** The dashboard counts DOM mutations with a `MutationObserver`: each
  market tick costs 3 mutations (price text, change text, change class), whatever the table size
  ([examples/dashboard](../examples/dashboard)).
- **Statecharts make "is the timer still running?" disappear.** The dashboard's price loop is an effect of the
  `Live` state; `Pause` and `Disconnect` interrupt it. The test drives it with `TestClock` and checks that no
  tick happens while paused ([connection.test.ts](../examples/dashboard/test/connection.test.ts)).
- **Debouncing is a forked sleep in a watcher.** Each keystroke reruns the watcher, which interrupts the
  previous sleep fiber; no timer ids, no cleanup code.
- **happy-dom quirk:** `click()` on a checkbox fires `change` only when the element is attached to the
  document. Tests attach their container to `document.body`.

- **The adapters reused the kit unchanged** across five renderers, after two kit fixes they surfaced:
  renderer-neutral key events in `Tabs`, and `whenVisible` before focusing the dialog (effect/ui in Chrome
  renders one pass later, so focus was silently lost). Both found by driving the examples in headless Chrome.
- **Bundle reality:** dashboard 22 kB gzip (sigil + Effect core), todos 48 kB (router, Schema, KeyValueStore),
  React or effect/ui plus sigil ~85 kB.

### About other products

- **Every renderer port converges on ~8–11 operations** (Solid universal 10, Vue nodeOps 10+4, Effect UI host
  11+11 optional, React reconciler ~40). sigil's has 11, including `createFragment` and `createMarker`, which
  a terminal or native tree must emulate (the tree host does it with plain objects).
- **Effect UI already has the best non-JSX story in the Effect world**: its OpenTUI builder rejects text in
  layout tags at compile time and its `.children()` carries each child's Effect requirements. sigil's builder
  types structure but not requirements; that is a possible next step.
- **zag-js needs one `normalizeProps` per framework** because React wants `tabIndex`/`className` and the DOM
  wants `tabindex`/`class`. sigil's kit returns DOM-style bags and each adapter normalises them.
- **Binding external stores to React** is a solved pattern (`useSyncExternalStore`, a cached snapshot, a
  selector). effect-atom's React binding caches one store per atom; XState's adds a comparator.

See also: [adapters/](adapters/) for each binding, and [research/renderers-and-bindings.md](research/renderers-and-bindings.md).

## 2026-12-10 — first proof of concept

See [design.md](design.md) and [comparison.md](comparison.md): signals instead of a VDOM, statecharts with
state-scoped Effects, a TanStack-style router on FindMyWay, the browser walkthrough that found the region
leak, and the signal benchmark against Effect Atom.
