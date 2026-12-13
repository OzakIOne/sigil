# Performance and bundle size

Measured 2026-12-13 on one machine (AMD Ryzen 5 3600, headless Chrome 158, Node 26.13). Gaps under 10% are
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
| create 1k rows        |    37.9 |   44.4 |    38.7 |      45.5 |     46.1 |
| replace 1k rows       |    41.8 |   47.7 |    42.5 |      49.6 |     52.9 |
| update every 10th     |    10.1 |   10.9 |     9.9 |      12.6 |     11.3 |
| select row            |     0.1 |    0.4 |     0.2 |       0.9 |      0.8 |
| swap rows             |     3.5 |    5.0 |     3.8 |       4.7 |     39.4 |
| remove row            |     3.5 |    4.9 |     3.6 |       4.5 |      4.3 |
| create 10k rows       |   397.7 |  467.0 |   399.8 |     446.8 |    565.1 |
| append 1k to 1k       |    47.2 |   54.5 |    48.5 |      57.5 |     51.6 |
| clear 1k rows         |     3.5 |    4.5 |     3.9 |       4.0 |      6.8 |
| heap after 1k rows    |  1.7 MB | 7.0 MB |  3.6 MB |    4.4 MB |   4.7 MB |
| DOM nodes for 1k rows |  10 000 | 10 004 |  10 000 |    10 000 |   10 000 |
| node moves for a swap |       4 |      4 |       4 |         4 |    1 994 |

Solid is within 5% of hand-written DOM code everywhere but select. sigil is 8–43% slower than vanilla (17% on
create 1k; select takes 0.4 ms against 0.1) and slower than Solid on every row; it beats effect/ui and React on
create 1k, select and update. sigil uses the most memory:
7.0 MB for 1k rows, against Solid's 3.6 MB. `pnpm bench:memory` (10,000 rows) measures 38.1 MB against Solid's
15.5 MB, 2.46×; the gate fails above 2.55×.

The cost is the projection: each row is a `Proxy` with a signal per property read, on top of the row's owner and
bindings.

## Machine density

[`bench/machines.ts`](../bench/machines.ts) holds 5,000 live machines per library in headless Chrome and
reads the heap after forced GCs (median of three pages), then sends events to one machine whose changed field
a listener reads (sigil: `handle.send.Hit()` and a `watch` on `handle.select`; Dunky: `select(…).subscribe`;
XState: `subscribe` with a diff). The scenarios ([engine.ts](../bench/machines/src/engine.ts)) are the same
for every library: a 2-field and a 64-field context (`thin`, `fat`; sigil's is a `valueMachine` whose value
is that record), one boolean (`toggle`, a `valueMachine` without `task`), and a dialog whose Open state owns
work (sigil's is the kit's `Dialog.machine`, which also runs focus, dismissal and an `onOpenChange` background
stream; the others hold one document listener while open). Each machine is sent its event once (the dialog
twice, so it ends closed). Zag's `send` is batched to a microtask, so it has memory numbers only.

| Scenario | sigil memory |  Dunky | XState |    Zag | sigil events/s | Dunky | XState |
| -------- | -----------: | -----: | -----: | -----: | -------------: | ----: | -----: |
| thin     |       1.7 KB | 0.7 KB | 1.8 KB | 4.7 KB |          2.3 M | 8.9 M |  658 K |
| fat      |       2.0 KB | 0.9 KB | 3.4 KB |  69 KB |          1.9 M | 7.4 M |   84 K |
| toggle   |       1.7 KB | 0.7 KB | 1.8 KB | 3.7 KB |          2.4 M | 8.2 M |  658 K |
| dialog   |       8.8 KB | 0.7 KB | 1.9 KB | 5.7 KB |          232 K | 2.1 M |  179 K |

For plain machines sigil holds a machine in less memory than XState and sends 3.5–22× more events per
second; Dunky, which mutates one context object in place and has no Schema state, event log, replay or Effect
work, uses 2–2.5× less memory and sends 3.5–4× more. The dialog is the kit's machine, which starts its focus, dismissal and focus-trap work through `HostEffects` (none here: the bench runs it without a host) on every open and keeps an `onOpenChange` stream for its life: it costs more memory than the other libraries' dialogs and sends more events than XState's. Of what a plain send costs,
about a third is the signal graph updating the observer and a fifth the transition. The gate fails when a ratio
to Dunky exceeds the highest of three runs +20% (`allowed` in the script).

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

| App                                                            | What it uses                            |     Size |
| -------------------------------------------------------------- | --------------------------------------- | -------: |
| counter ([counter.sigil.ts](../bench/vs/counter.sigil.ts))     | a machine, `select`, `h`, `render`      |  56.6 kB |
| two-route app ([router.sigil.ts](../bench/vs/router.sigil.ts)) | + router, a loader, a lazy page         |  52.7 kB |
| dashboard                                                      | + `resource`, SSE, Schedule             |  74.8 kB |
| todos                                                          | + router, KeyValueStore, yumcss classes |  77.8 kB |
| notes                                                          | + JSX, lazy routes, kit Dialog and Tabs |  85.1 kB |
| effect-ui-kit                                                  | + effect/ui                             | 107.2 kB |
| react-kit                                                      | + React 19                              | 123.4 kB |

The first two are `pnpm size --app` (bench/size/measure.ts); the examples are every JS chunk of `pnpm build`.
The two-route app is smaller than the counter because its page is a lazy chunk and Vite splits shared code
differently; both carry the same floor.

That floor is the Effect runtime, Schema (states and events are Schemas) and effect-machine (actor, mailbox,
transitions): any app with state pays it, since its state is a machine. Solid's counter is 11.4 kB.
[bundle.test.ts](../packages/sigil/test/bundle.test.ts) fails if the counter passes 63.5 kB (its measured size,
57.7 kB, +10%).

effect-machine's package.json has no `"sideEffects": false`; `@sigil/vite` marks it side-effect free so unused
modules such as its test harness are dropped. The flag belongs upstream.

## HttpRouter size

Each entry built alone as an app by Vite 8 with `@sigil/vite` ([bench/size](../bench/size), `--app`):

| Entry             | What it does                                                                |      min |    gzip |
| ----------------- | --------------------------------------------------------------------------- | -------: | ------: |
| `effect-core.ts`  | `Effect.runFork` of one `Effect.sync`                                       |  18.6 kB |  6.7 kB |
| `findmyway.ts`    | FindMyWay: two routes, one match                                            |  11.4 kB |  4.2 kB |
| `httprouter.ts`   | HttpRouter: two routes, `fromWeb(new Request(location.href))`, one dispatch |  96.0 kB | 32.8 kB |
| `sigil-router.ts` | a whole sigil app: router, machines, DOM host, one route                    | 150.1 kB | 50.3 kB |

HttpRouter's cost is mostly what any Effect app pays anyway: the Effect runtime and the Schema parser. What it
adds for a client (Multipart, `ByteSize`, request parsing) is server code a browser never runs. sigil uses
FindMyWay alone because HttpRouter picks one route per URL (no layouts) and returns HTTP responses, not because
of size.

## Vite

`@sigil/vite` ([packages/vite](../packages/vite/src/index.ts)) holds the config every app needs:

| Setting                                                                          | Why                                                                       |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `resolve.dedupe: ["effect"]`                                                     | one copy of Effect, or services and schemas from two copies stop matching |
| JSX for `@sigil/jsx`, unless the app set its own                                 | JSX apps need no config; React apps keep `importSource: "react"`          |
| `treeshake: { propertyReadSideEffects: false, unknownGlobalSideEffects: false }` | Effect and sigil have no side effects on property or global reads         |
| `effect-machine` marked side-effect free                                         | drops its unused modules                                                  |

**Lazy loading** needs no plugin: `Route.lazy(() => import("./Page.ts"))` makes one chunk per page, and the
router fetches a page's chunk together with its data on intent (hover or focus, after 50 ms).

## Route chunks: measured

The notes app splits each page into its own chunk with `Route.lazy`. [bench/chunks.ts](../bench/chunks.ts)
builds it twice, as written and with every page imported eagerly, and loads both in headless Chrome (median of
7, JS bodies gzipped by the script):

| Build | Load                       |                  JS files | JS gzip |       First render |
| ----- | -------------------------- | ------------------------: | ------: | -----------------: |
| split | `/`                        |                         2 | 76.3 kB |              87 ms |
| eager | `/`                        |                         1 | 78.1 kB |              90 ms |
| split | `/settings` (direct)       |                         4 | 81.3 kB |              98 ms |
| eager | `/settings` (direct)       |                         1 | 78.1 kB |             101 ms |
| split | hover, then click Settings | 2 chunks fetched on hover |         | click→render 54 ms |
| eager | hover, then click Settings |          nothing to fetch |         | click→render 54 ms |

Splitting saves little: the shared floor (Effect, Schema, effect-machine) is most of every page. The home
page downloads 2% less JS; opening the settings page directly costs 3.2 kB more over three more requests.
Hovering a link fetches the page's chunks before the click, and the click renders as fast as in the eager build.

## Next obvious steps (not done)

1. **Heap is 4× vanilla** (7.0 vs 1.7 MB for 1k rows). Projections cost a `Proxy` and a signal per property
   read; compile known row shapes to plain getters, and give rows without reactive bindings no owner.
2. **Bundle floor.** A machine counter is 56.6 kB. Measure what effect-machine and Schema add on top of the
   Effect runtime, and what a machine without Schema states would cost.
3. **Hot module replacement for components.** Today an edited view reloads the page (state is lost). A
   `@sigil/vite` transform that wraps `component(...)` exports and swaps them in place, as solid-refresh does,
   would keep machine and router state across edits.
4. **Event delegation** (one listener per event type at the mount root, as Solid does) would remove
   `addEventListener` per element, but changes `currentTarget` and needs a delegation root for every host
   mount (islands, portals). Measure before adopting.
5. **Template cloning** (`cloneNode` of a static row skeleton) is what makes vanilla and Solid faster on create. It
   needs either a compiler or cached tagged templates (see [solid-and-atom.md](research/solid-and-atom.md) §4
   ideas 5–6).
