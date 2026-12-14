# Performance and bundle size

Measured 2026-12-14 on one machine (AMD Ryzen 5 3600, headless Chrome 158, Node 26.13). Gaps under 10% are
noise. Reproduce:

```sh
cd bench/dom && nix develop ../.. -c pnpm exec vite build && nix develop ../.. -c pnpm exec vite preview --port 4173 &
nix develop -c node bench/run.ts --impls=vanilla,sigil,solid,effectui,react --runs=9
nix develop -c pnpm size                      # bench/size/measure.ts; add --app to build as an application
nix develop -c pnpm bench:memory              # heap after 10,000 rows, against Solid
nix develop -c pnpm bench:machines            # memory and events/s per machine, against Dunky, XState, Zag
nix develop -c node bench/chunks.ts --runs=7
```

[`bench/dom`](../bench/dom/src) implements the js-framework-benchmark table in each stack: hand-written DOM
(`vanilla.ts`, the reference), sigil (one table machine, rows read through its projection), Solid 2,
effect/ui and React 19 with keyed memoised rows. Each operation is timed from the call to the forced layout,
median of 9, with a GC before each sample.

## DOM operations (ms)

| operation             | vanilla |  sigil | Solid 2 | effect/ui | React 19 |
| --------------------- | ------: | -----: | ------: | --------: | -------: |
| create 1k rows        |    39.4 |   49.5 |    41.6 |      46.7 |     45.4 |
| replace 1k rows       |    43.0 |   51.1 |    46.8 |      52.7 |     53.0 |
| update every 10th     |    10.0 |   10.9 |    10.8 |      13.3 |     11.6 |
| select row            |     0.1 |    0.1 |     0.3 |       0.9 |      0.8 |
| swap rows             |     3.7 |    5.1 |     3.9 |       4.8 |     41.4 |
| remove row            |     3.6 |    4.8 |     3.8 |       4.6 |      4.5 |
| create 10k rows       |   397.9 |  492.7 |   415.4 |     440.0 |    572.7 |
| append 1k to 1k       |    46.4 |   57.8 |    50.4 |      54.4 |     53.1 |
| clear 1k rows         |     3.3 |    4.2 |     4.0 |       3.6 |      7.2 |
| heap after 1k rows    |  1.7 MB | 3.7 MB |  3.6 MB |    4.3 MB |   4.7 MB |
| DOM nodes for 1k rows |  10 000 | 10 004 |  10 000 |    10 000 |   10 000 |
| node moves for a swap |       4 |      4 |       4 |         4 |    1 994 |

Solid is within 10% of hand-written DOM code everywhere but select and clear. sigil is 9–38% slower than
vanilla on every operation but select, where it ties (0.1 ms, the fastest of the four frameworks), and slower
than Solid on every row but select. It beats effect/ui on update and select, and React on replace, update,
select, swap, 10k and clear. Its create and append are the slowest of the four (49.5 ms against Solid's 41.6
on create 1k; a first run the same night, with the machine busier, measured 54.6). A run of 9 moves by up to
10% between runs on this machine.

Memory is no longer sigil's weak point: 3.7 MB for 1k rows, level with Solid's 3.6 MB (7.0 MB on 2026-12-13,
before the signal engine and projections were rewritten for memory). `pnpm bench:memory` (10,000 rows)
measures 13.2 MB against Solid's 15.5 MB, 0.86× (2.43× on 2026-12-13); the gate fails above 2.55×.

## Machine density

[`bench/machines.ts`](../bench/machines.ts) holds 5,000 live machines per library in headless Chrome and
reads the heap after forced GCs (median of three pages), then sends events to one machine whose changed field
a listener reads (sigil: `handle.send.Hit()` and a `watch` on `handle.select`; Dunky: `select(…).subscribe`;
XState: `subscribe` with a diff). The scenarios ([engine.ts](../bench/machines/src/engine.ts)) are the same
for every library: a 2-field and a 64-field context (`thin`, `fat`; sigil's is a `valueMachine` whose value
is that record), one boolean (`toggle`, a `valueMachine` without `task`), and a dialog whose Open state owns
work (sigil's is the kit's `Dialog.machine`, which also runs focus, dismissal and focus-trap work; the others
hold one document listener while open). Each machine is sent its event once (the dialog
twice, so it ends closed). Zag's `send` is batched to a microtask, so it has memory numbers only.

| Scenario | sigil memory |   Dunky |  XState |     Zag | sigil events/s |  Dunky | XState |
| -------- | -----------: | ------: | ------: | ------: | -------------: | -----: | -----: |
| thin     |      1.08 KB | 0.69 KB | 1.83 KB | 4.74 KB |         2.49 M | 8.19 M |  634 K |
| fat      |      1.32 KB | 0.93 KB | 3.35 KB | 68.5 KB |         2.05 M | 6.89 M |   83 K |
| toggle   |      1.05 KB | 0.68 KB | 1.83 KB | 3.71 KB |         2.79 M | 8.18 M |  648 K |
| dialog   |      1.59 KB | 0.69 KB | 1.87 KB | 5.71 KB |          733 K | 2.06 M |  174 K |

For plain machines sigil holds a machine in less memory than XState and sends 4.5–25× more events per
second; Dunky, which mutates one context object in place and has no Schema state, event log, replay or Effect
work, uses 1.4–1.6× less memory and sends 2.8–3.4× more. With no event log, replay or WebMCP provided, an actor pays nothing for them (one instrumentation seam, whose hooks are absent). The dialog is the kit's machine, which starts its
focus, dismissal and focus-trap work through `HostEffects` (none here: the bench runs it without a host) on
every open: it holds less memory than XState's dialog and sends 4.2× more events. The gate fails when a
ratio to Dunky exceeds the one measured when it was set +20% (`allowed` in the script); every scenario passed.

## Why it is fast

| Technique                                                                                                                                             | Where                                                           | What it buys                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------- |
| **A projection writes only what changed**: a new snapshot is reconciled by key, and only the signals of values that differ are written                | [machine/project.ts](../packages/sigil/src/machine/project.ts)  | one text node per renamed row           |
| **Keyed moves follow the longest increasing subsequence**                                                                                             | `For` in [render/view.ts](../packages/sigil/src/render/view.ts) | a swap moves 4 nodes                    |
| **`selector(source)`**: `isSelected(id)` notifies only the two rows whose answer changed                                                              | [signal/core.ts](../packages/sigil/src/signal/core.ts)          | select is O(1), not O(n) watchers       |
| **Text regions have no markers** until they hold something other than text                                                                            | `region`                                                        | no comment nodes for text bindings      |
| **Rows that build one element are that element**: no per-row marker pair                                                                              | `For`                                                           | 4 extra DOM nodes for 1k rows, not 4004 |
| **A list built from nothing is inserted in one fragment**; an emptied list is cleared with one `Range.deleteContents` (`Host.clearBetween`, optional) | `For`, [dom/host.ts](../packages/sigil/src/dom/host.ts)         | fewer layout invalidations              |
| **One shared event listener function**; the handler lives in an `$$type` property                                                                     | dom/host.ts                                                     | no Map and no closure per element       |

## Bundle size (gzip, all chunks)

| App                                                            | What it uses                                                    |     Size |
| -------------------------------------------------------------- | --------------------------------------------------------------- | -------: |
| counter ([counter.sigil.ts](../bench/vs/counter.sigil.ts))     | a machine, `select`, `h`, `render`                              |  41.0 kB |
| two-route app ([router.sigil.ts](../bench/vs/router.sigil.ts)) | + router, a loader, a lazy page                                 |  59.8 kB |
| dashboard                                                      | + a task per search, a port over SSE, Schedule                  |  71.8 kB |
| board                                                          | + a port, optimistic writes, kit                                |  75.1 kB |
| kitchen-sink                                                   | + router, lazy pages, deferred data, blocking                   |  77.0 kB |
| chat                                                           | + a port, streamed replies, Markdown                            |  87.4 kB |
| solid-notes                                                    | + router, Markdown preview, localStorage                        |  91.8 kB |
| from-effect-ui                                                 | + six apps in one, uploads, snake                               |  92.8 kB |
| todomvc                                                        | + server functions (Effect RPC), hydration                      |  93.0 kB |
| effect-ui-kit                                                  | + effect/ui                                                     |  97.5 kB |
| hackernews                                                     | + server functions, hydration, lazy pages                       | 100.2 kB |
| todos                                                          | + server functions, hydration, KeyValueStore, yumcss classes    | 101.7 kB |
| react-kit                                                      | + React 19                                                      | 110.7 kB |
| notes                                                          | + JSX, lazy routes, kit Dialog and Tabs, server functions, chat | 122.3 kB |

The first two are `pnpm size --app` (bench/size/measure.ts); the examples are every JS file of the client
build after `pnpm build` (`dist/client` for the server-rendered ones), each gzipped by Node's `zlib`.

That floor is the Effect runtime and Schema (states and events are Schemas); sigil's machine definition and
actor are a few kB on top. A server-rendered app also carries the Effect RPC client of its server functions
and hydration: todos went from 77.8 kB (2026-12-13, client-only, with effect-machine's runtime) to 101.7 kB,
notes from 85.1 kB to 122.3 kB. Before sigil defined and ran its own machines (2026-12-13), every app also
carried effect-machine's actor runtime: the counter was 66.0 kB. Solid's counter is 11.4 kB.
[bundle.test.ts](../packages/sigil/test/bundle.test.ts) fails if the counter passes 43,283 B (its measured
size, 42,022 B, +3%).

Where the counter's bytes go (2026-12-14, minified, from the source map): 90 kB of Effect (the runtime, Schema's
AST, the logger that reports a failing component: 3 kB gzip of it) and 33 kB of sigil, 19 kB of which is the
machine (actor, projections, the definition). Effect plus one decoded tagged union is already 24.3 kB gzip.
Tree-shaking with `propertyReadSideEffects: false` would save 2.6 kB (dead `DateTime` and `BigDecimal` code
Effect keeps for its object spreads) but also drops reads kept for tracking, such as `For`'s `void
items.length`: sigil leaves it on.

## HttpRouter size

Each entry built alone as an app by Vite 8 with `@sigil/vite` ([bench/size](../bench/size), `--app`):

| Entry             | What it does                                                                |      min |    gzip |
| ----------------- | --------------------------------------------------------------------------- | -------: | ------: |
| `effect-core.ts`  | `Effect.runFork` of one `Effect.sync`                                       |  18.8 kB |  6.8 kB |
| `findmyway.ts`    | FindMyWay: two routes, one match                                            |  11.4 kB |  4.2 kB |
| `httprouter.ts`   | HttpRouter: two routes, `fromWeb(new Request(location.href))`, one dispatch | 128.8 kB | 43.5 kB |
| `sigil-router.ts` | a whole sigil app: router, machines, DOM host, one route                    | 179.5 kB | 60.5 kB |

HttpRouter's cost is mostly what any Effect app pays anyway: the Effect runtime and the Schema parser. What it
adds for a client (Multipart, `ByteSize`, request parsing) is server code a browser never runs. sigil uses
FindMyWay alone because HttpRouter picks one route per URL (no layouts) and returns HTTP responses, not because
of size.

## Vite

`@sigil/vite` ([packages/vite](../packages/vite/src/index.ts)) holds the config every app needs:

| Setting                                          | Why                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| `resolve.dedupe: ["effect"]`                     | one copy of Effect, or services and schemas from two copies stop matching |
| JSX for `@sigil/jsx`, unless the app set its own | JSX apps need no config; React apps keep `importSource: "react"`          |
| the first page's modules in the entry chunk      | a lazy page does not split the shared code into more files (below)        |

**Lazy loading** needs no plugin: `Route.lazy(() => import("./Page.ts"))` makes one chunk per page, and the
router fetches a page's chunk together with its data on intent (hover or focus, after 50 ms).

## Route chunks: measured

The notes app splits each page into its own chunk with `Route.lazy`, and its server entry renders every page
(`sigil({ server })`). [bench/chunks.ts](../bench/chunks.ts) builds it twice, as written and with every page
imported eagerly, serves both with `vite preview` and loads them in headless Chrome (median of 7, JS bodies
gzipped by the script, kB of 1024 bytes). "Shown" is when the page's content is in the DOM: the server's HTML
holds it, so it comes before the scripts run.

| Build | Load                       |         JS files |  JS gzip |              Shown |
| ----- | -------------------------- | ---------------: | -------: | -----------------: |
| split | `/`                        |                1 |  99.5 kB |              99 ms |
| eager | `/`                        |                1 | 101.5 kB |             102 ms |
| split | `/settings` (direct)       |                2 | 101.6 kB |             110 ms |
| eager | `/settings` (direct)       |                1 | 101.5 kB |             102 ms |
| split | hover, then click Settings | 1 chunk on hover |          | click→render 50 ms |
| eager | hover, then click Settings | nothing to fetch |          | click→render 52 ms |

The home page loads 2 kB less JS than the eager build, and a direct load of another page about as much. It
used to load more (105.0 kB in 3 files against 101.5 kB, measured on the same code): left alone, Rolldown put
the code the entry shares with its lazy pages (Effect, sigil, the JSX runtime) in a common chunk of its own,
so the first page loaded the entry, that chunk and a small one shared by two pages, gzipped apart and tied by
an import list of some 700 minified names. `@sigil/vite` now keeps everything the first page loads in the
entry chunk (a `codeSplitting` group of the `$initial` modules, client build only, unless the app set its own
`codeSplitting`), and a lazy page imports what it needs from the entry.
[route-chunks.test.ts](../examples/notes/test/route-chunks.test.ts) fails when the notes home page loads
more than one file or more gzipped JS than the eager build. The server's HTML still shows the page before
either build's scripts run; hovering a link fetches the page's chunk before the click.

## Next obvious steps (not done)

1. **Create is the slowest of the four** (49.5 ms for 1k rows against vanilla's 39.4) and heap is 2.2×
   vanilla (3.7 vs 1.7 MB). Projections cost a `Proxy` and a signal per property read; compile known row
   shapes to plain getters, and give rows without reactive bindings no owner.
2. **Bundle floor.** A machine counter is 41.0 kB; Effect with Schema is 24.3 kB of it. A handle carries
   every reader (`project` too), so a counter ships projections it never uses.
3. **Hot module replacement for components.** Today an edited view reloads the page (state is lost). A
   `@sigil/vite` transform that wraps `component(...)` exports and swaps them in place, as solid-refresh does,
   would keep machine and router state across edits.
4. **Event delegation** (one listener per event type at the mount root, as Solid does) would remove
   `addEventListener` per element, but changes `currentTarget` and needs a delegation root for every host
   mount (islands, portals). Measure before adopting.
5. **Template cloning** (`cloneNode` of a static row skeleton) is what makes vanilla and Solid faster on create. It
   needs either a compiler or cached tagged templates (see [solid-and-atom.md](research/solid-and-atom.md) §4
   ideas 5–6).
