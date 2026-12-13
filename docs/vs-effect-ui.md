# sigil vs effect/ui

The same apps, written idiomatically in sigil and in effect/ui (`effect/ui` from effect 4.2.0), measured the
same way. Every number below comes from a script in [bench/](../bench) that you can rerun. Measured
2026-12-14 on one machine: AMD Ryzen 5 3600 (12 threads), 62 GB
RAM, headless Chrome 158, Node 26.13. The machine was shared with other work, so treat differences under ~10%
as noise.

## Summary

| Aspect                                            | sigil                                  | effect/ui                             | Winner    | How measured                                                                                                         |
| ------------------------------------------------- | -------------------------------------- | ------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------- |
| DOM writes for one counter click                  | 1 text node                            | 1 text node                           | tie       | [granularity.ts](../bench/vs/granularity.ts)                                                                         |
| User code re-run for one click                    | 1 bound accessor                       | 1 to 4 `view`s, plus a 1000-item list | sigil     | [granularity.ts](../bench/vs/granularity.ts)                                                                         |
| Click, counter in its own component               | 0.04 ms                                | 0.05 ms                               | tie       | [granularity.ts](../bench/vs/granularity.ts)                                                                         |
| Click, counter beside 1000 items in one component | 0.04 ms                                | 0.16 ms (0.05 ms with `h.lazy`)       | sigil     | [granularity.ts](../bench/vs/granularity.ts)                                                                         |
| js-framework-benchmark, 1k rows                   | faster on update, select               | faster on create 10k, clear           | mixed     | [run.ts](../bench/run.ts), [effectui.ts](../bench/dom/src/effectui.ts)                                               |
| Heap after 1k jfb rows                            | 3.7 MB                                 | 4.3 MB                                | sigil     | [run.ts](../bench/run.ts)                                                                                            |
| Heap for 10 000 bound text nodes                  | 0.57 MB                                | 2.82 MB                               | sigil     | [granularity.ts](../bench/vs/granularity.ts)                                                                         |
| Bundle, counter app (min+gzip)                    | 44.3 kB                                | 59.2 kB                               | sigil     | [measure.ts](../bench/size/measure.ts) `--app`                                                                       |
| Cold first render, counter                        | 40 ms                                  | 44 ms                                 | tie       | [startup.ts](../bench/vs/startup.ts)                                                                                 |
| Cold first render, 1000 rows                      | 69 ms                                  | 62 ms                                 | effect/ui | [startup.ts](../bench/vs/startup.ts)                                                                                 |
| Code for the list + form app                      | 104 lines, 745 tokens                  | 78 lines, 609 tokens                  | effect/ui | [ceremony.ts](../bench/vs/ceremony.ts)                                                                               |
| Type checks: content model (`div` in `ul`)        | caught                                 | not caught                            | sigil     | [types.ts](../bench/vs/types.ts)                                                                                     |
| Type checks: missing service at mount             | caught                                 | caught                                | tie       | [types.ts](../bench/vs/types.ts)                                                                                     |
| Type checks: void children, event payloads        | caught                                 | caught                                | tie       | [types.ts](../bench/vs/types.ts)                                                                                     |
| Server render of the 1000-item page               | 1.09 ms                                | 0.55 ms                               | effect/ui | [ssr.ts](../bench/vs/ssr.ts)                                                                                         |
| SSR with hydration                                | `renderDocument` + `start`             | state transfer, hydration, prerender  | tie       | reading the APIs                                                                                                     |
| Server functions, forms without JS                | `ServerFn.make`, `fn.form`             | none (HttpApi endpoints)              | sigil     | [fn-form.test.ts](../packages/sigil/test/fn-form.test.ts)                                                            |
| Server-sent events into machine state             | `Port.layerEventSource` + `Port.serve` | via `AtomHttpApi` / stream queries    | sigil     | [port-eventsource.test.tsx](../packages/sigil/test/port-eventsource.test.tsx), [sse-check.ts](../bench/sse-check.ts) |

In one sentence: both write only the changed text node to the DOM; sigil gets there by running one function,
effect/ui by re-running whole `view`s and diffing. Both hold state as Schema data changed by named events, carry
Effect and Schema, and check services at compile time. effect/ui renders HTML twice as fast on the server,
starts the 1000-row page faster and needs less code. sigil re-runs less code per change, ships 15 kB less,
holds less heap, checks the HTML content model, and its router preloads on hover.

## Rerun

```sh
cd bench/dom && nix develop ../.. -c pnpm exec vite build
nix develop ../.. -c pnpm exec vite preview --port 4173      # in its own terminal; stop with pkill -f "[p]ort 4173"
nix develop -c node bench/run.ts --impls=vanilla,sigil,solid,effectui,react --runs=9
nix develop -c node bench/vs/granularity.ts --runs=15
nix develop -c node bench/vs/startup.ts --runs=9
cd bench/size && nix develop ../.. -c node measure.ts [--app] ../vs/counter.sigil.ts ../vs/counter.effectui.ts ../vs/todo.sigil.ts ../vs/todo.effectui.ts
nix develop -c node bench/vs/ceremony.ts
nix develop -c node --conditions=production bench/vs/ssr.ts --runs=200
```

`bench/dom` is a Vite production build (effect/ui's development checks are compiled out; checked by grepping
the bundle). Each framework is its own chunk, loaded by `?impl=` ([main.ts](../bench/dom/src/main.ts)) or by
`?app=` on [vs.html](../bench/dom/vs.html) ([vs.ts](../bench/dom/src/vs.ts)).

## 1. Update granularity

The page, built twice ([granularity.sigil.ts](../bench/vs/granularity.sigil.ts),
[granularity.effectui.ts](../bench/vs/granularity.effectui.ts)): a header, a `ul` of 1000 static items, and a
counter (`span#count` + `button#inc`) two components below the page. Shapes:

- **nested**: the counter owns its count (local Model in effect/ui, its own `valueMachine` in sigil).
- **lifted**: the page owns the count and passes it down two levels (props + `onEmit` in effect/ui, the
  machine's handle in sigil).
- **same**: the list and the counter are one component.
- **-lazy**: the effect/ui list is wrapped in `h.lazy(StaticList, items)`, the guide's way to skip unchanged
  subtrees. sigil has no equivalent and needs none; its rows are the same code.
- **rows**: 1000 `Row` child components; the click changes the label prop of row 500.

The driver clicks `#inc` with `button.click()`, waits one microtask (effect/ui flushes on a microtask; sigil's
actor handles the event and writes synchronously), and forces layout. A MutationObserver on `#app` records everything. Each `view` call in
effect/ui and each bound accessor or component body in sigil bumps a counter.

| shape       | framework | mutation records for 1 click        | DOM nodes touched | functions re-run for 1 click                 |
| ----------- | --------- | ----------------------------------- | ----------------: | -------------------------------------------- |
| nested      | sigil     | characterData on text in span#count |                 1 | count text ×1                                |
| nested      | effect/ui | characterData on text in span#count |                 1 | Counter ×1                                   |
| lifted      | sigil     | characterData on text in span#count |                 1 | count text ×1                                |
| lifted      | effect/ui | characterData on text in span#count |                 1 | Page ×1, StaticList ×1, Panel ×1, Counter ×1 |
| lifted-lazy | effect/ui | characterData on text in span#count |                 1 | Page ×1, Panel ×1, Counter ×1                |
| same        | sigil     | characterData on text in span#count |                 1 | count text ×1                                |
| same        | effect/ui | characterData on text in span#count |                 1 | Page ×1, StaticList ×1                       |
| same-lazy   | effect/ui | characterData on text in span#count |                 1 | Page ×1                                      |
| rows        | sigil     | characterData on text in li         |                 1 | row text ×1                                  |
| rows        | effect/ui | characterData on text in li         |                 1 | Page ×1, Row ×1                              |

sigil's rows for `lifted-lazy` and `same-lazy` are identical to `lifted` and `same`. **So "only the part that
changed gets updated in the DOM" holds for both.** effect/ui's keyed diff ends in one `setText`; it never
rewrites the 1000 items. The difference is the work before the write: a re-run `StaticList` rebuilds 1000 `li`
view nodes and the diff walks them, and in `rows` the page rebuilds 1000 child nodes and compares their props.

| shape       | framework | 1 click (ms) | 100 clicks, one flush each (ms) | 100 clicks in one task (ms) |
| ----------- | --------- | -----------: | ------------------------------: | --------------------------: |
| nested      | sigil     |        0.040 |                             5.0 |                         1.2 |
| nested      | effect/ui |        0.050 |                             4.6 |                         0.8 |
| lifted      | sigil     |        0.040 |                             3.6 |                         0.8 |
| lifted      | effect/ui |        0.190 |                            17.6 |                        12.5 |
| lifted-lazy | effect/ui |        0.060 |                             6.2 |                         1.9 |
| same        | sigil     |        0.040 |                             3.5 |                         0.9 |
| same        | effect/ui |        0.160 |                            16.1 |                         0.8 |
| same-lazy   | effect/ui |        0.050 |                             4.1 |                         0.7 |
| rows        | sigil     |        0.350 |                            35.8 |                         4.4 |
| rows        | effect/ui |        0.470 |                            47.9 |                         2.3 |

"1 click" is the median of 15 samples of 10 clicks each, each click followed by its flush and a forced layout
(`performance.now()` is coarsened to 0.1 ms, so single clicks can't be timed). "One flush each" is 100 such
clicks in a row; "in one task" is 100 clicks, then one flush. The 100-click runs re-ran exactly 100× each
function listed in the first table.

- sigil costs 0.04 ms per click in every counter shape: the event goes through the actor and its transition,
  which run synchronously, before `select` writes the text node (0.15 ms when measured on 2026-12-13). With
  the counter in its own component (`nested`), the two are equal.
- When the counter's component also builds the list (`same`) or the count is lifted above it (`lifted`),
  effect/ui re-runs the list and costs 4–5× more. `h.lazy` brings it back to 0.05–0.06 ms.
- **Batching:** 100 clicks in one task render once in effect/ui's `same` (0.8 ms instead of 16.1). In `lifted`
  they don't batch (12.5 ms): before a message reaches a child, effect/ui renders its dirty ancestors first
  (`renderAbove` in `effect/src/ui/internal/kernel.ts`), so every click re-renders the page. sigil runs every
  event (0.8–1.2 ms for 100), each ending in a single text write.
- `rows` includes a full browser layout of 1000 rows per click, which dominates both.

## 2. js-framework-benchmark

[effectui.ts](../bench/dom/src/effectui.ts) is the idiomatic version per the guides: one component, the rows
in a Schema Model, one message per button, rows built with `h.lazy(RowView, row, selected)` and keyed with
`.key(id)` (the example in `View.ts`). Each operation calls `root.send` and the timed span ends after the
microtask flush and a forced layout ([run.ts](../bench/run.ts) awaits operations that return a promise).
Median of 9, GC before each sample.

| operation (ms)        | vanilla |  sigil | effect/ui | React 19 |
| --------------------- | ------: | -----: | --------: | -------: |
| create 1k rows        |    39.4 |   49.5 |      46.7 |     45.4 |
| replace 1k rows       |    43.0 |   51.1 |      52.7 |     53.0 |
| update every 10th     |    10.0 |   10.9 |      13.3 |     11.6 |
| select row            |     0.1 |    0.1 |       0.9 |      0.8 |
| swap rows             |     3.7 |    5.1 |       4.8 |     41.4 |
| remove row            |     3.6 |    4.8 |       4.6 |      4.5 |
| create 10k rows       |   397.9 |  492.7 |     440.0 |    572.7 |
| append 1k to 1k       |    46.4 |   57.8 |      54.4 |     53.1 |
| clear 1k rows         |     3.3 |    4.2 |       3.6 |      7.2 |
| heap after 1k rows    |  1.7 MB | 3.7 MB |    4.3 MB |   4.7 MB |
| DOM nodes for 1k rows |  10 000 | 10 004 |    10 000 |   10 000 |
| node moves for a swap |       4 |      4 |         4 |    1 994 |

sigil's table is one machine; rows are read through its projection. Beyond the 10% noise, sigil is faster on
update and select, effect/ui on create 10k and clear; the other five are within 10%. sigil holds less heap (3.7
against 4.3 MB; it held 7.0 MB before the signal and projection rewrite of 2026-12-13). Select is 0.1 against
0.9 ms: `selector` touches two rows, effect/ui re-runs the view and compares 1000 `h.lazy` arguments. Both move only 4 nodes on a swap (both use a longest-increasing-subsequence diff).

## 3. Bundle size

Each app built alone by Vite 8 with `@sigil/vite` ([measure.ts](../bench/size/measure.ts)). The default library
build only strips whitespace from ES output, so `--app` builds the same entry as an application, which is what
a user ships.

| app (source)               | sigil min | sigil gzip | effect/ui min | effect/ui gzip |
| -------------------------- | --------: | ---------: | ------------: | -------------: |
| counter, `--app`           |  130.9 kB |    44.3 kB |      171.3 kB |        59.2 kB |
| list + form, `--app`       |  132.3 kB |    44.9 kB |      172.4 kB |        59.6 kB |
| counter, library build     |  175.4 kB |    50.3 kB |      228.5 kB |        66.9 kB |
| list + form, library build |  177.3 kB |    51.0 kB |      229.9 kB |        67.3 kB |

Sources: [counter.sigil.ts](../bench/vs/counter.sigil.ts), [counter.effectui.ts](../bench/vs/counter.effectui.ts),
[todo.sigil.ts](../bench/vs/todo.sigil.ts), [todo.effectui.ts](../bench/vs/todo.effectui.ts). Both floors
are the Effect runtime and Schema (every Model, message, machine state and event is one), plus the renderer;
sigil adds its machines and their actor. sigil's are 15–17 kB smaller in both builds.

## 4. Startup

[startup.ts](../bench/vs/startup.ts): a fresh browser context per sample (no HTTP or code cache), served by
`vite preview`. "First render" is when the app's content is in the DOM (a MutationObserver in the page's HTML
sets `window.firstRender`); "first paint" is the first contentful paint. Median of 9.

| page                   | first render (ms) | first paint (ms) | first render, CPU ×4 (ms) | first paint, CPU ×4 (ms) | JS loaded |
| ---------------------- | ----------------: | ---------------: | ------------------------: | -----------------------: | --------: |
| counter, sigil         |              40.0 |               48 |                     125.8 |                      140 |  143.0 kB |
| counter, effect/ui     |              43.9 |               56 |                     132.4 |                      148 |  186.6 kB |
| list + form, sigil     |              42.7 |               48 |                     130.5 |                      148 |  144.0 kB |
| list + form, effect/ui |              42.4 |               48 |                     137.7 |                      152 |  187.5 kB |
| 1000 rows, vanilla     |              22.6 |               84 |                      67.6 |                      296 |    5.0 kB |
| 1000 rows, sigil       |              68.5 |              128 |                     229.0 |                      420 |  144.0 kB |
| 1000 rows, effect/ui   |              61.8 |              112 |                     204.3 |                      384 |  187.6 kB |
| 1000 rows, React 19    |              66.7 |              120 |                     210.3 |                      400 |  218.6 kB |

"JS loaded" is the decoded (uncompressed) size of every script the page fetched, from Resource Timing, over
localhost. sigil loads 44 kB less JavaScript and starts the counter and list apps as fast as effect/ui; on
1000 rows it is 7 ms (10%) slower (not profiled).

## 5. Code size and ceremony

[ceremony.ts](../bench/vs/ceremony.ts) counts the four app sources above, formatted by the repo's prettier.
Lines are non-blank lines outside comments; tokens are identifiers, literals, operators and punctuation.

| app         | framework | lines | tokens | non-space chars |
| ----------- | --------- | ----: | -----: | --------------: |
| counter     | sigil     |    25 |    163 |             535 |
| counter     | effect/ui |    22 |    182 |             575 |
| list + form | sigil     |   104 |    745 |            1987 |
| list + form | effect/ui |    78 |    609 |            1672 |

Both ask for the same kind of code: a Schema for the state and one for the events or messages, and a handler
per event. effect/ui writes them as a Model and an `update`; sigil as a machine with transitions
(`valueMachine` when it is one value), plus `select` or `project` to read it. Both buy the same thing: every
change is a named, serialisable event (effect/ui's message log, sigil's event log; both readable over MCP).

## 6. Type safety

[types.ts](../bench/vs/types.ts) holds the probes. A caught mistake carries `@ts-expect-error`; an uncaught one
is a line that compiles. `tsc --noEmit` passing proves both.

| mistake                                        | sigil                                     | effect/ui                                        |
| ---------------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| `div` inside `ul`                              | caught (`ul` takes only `li`)             | compiles                                         |
| text inside `input`                            | caught                                    | caught (void element)                            |
| wrong event payload (`key` on a click)         | caught (typed DOM event, `currentTarget`) | caught (typed payload: `value`, `key`, `fields`) |
| a message the component doesn't have           | n/a (handlers are functions)              | caught                                           |
| attribute the element lacks (`href` on button) | caught                                    | caught for shorthands; `.attr()` is untyped      |
| service never provided, at mount               | caught: `render` requires it              | caught: the mount Layer still requires it        |

Both thread requirements from each child up to the mount: a sigil view's type is `View<Tag, E, R>`, and
`render` requires its `R`.

## 7. Other measurements

**Memory per bound text node.** 10 000 `span`s whose text can change: a projected list of 10 000 strings in
one machine in sigil, a Model array of 10 000 strings in effect/ui. JS heap retained after mount (GC before and
after, median of 5): sigil 0.57 MB, effect/ui 2.82 MB (~280 B per node: the retained view node). sigil makes a
signal only for each property that is read. The page with 1000 static items retains 0.21 MB in sigil and
0.43 MB in effect/ui (the last view tree is kept for the next diff). From [granularity.ts](../bench/vs/granularity.ts).

**Parent prop change.** The `rows` shape above: the page changes one of 1000 child props. effect/ui re-runs the
page `view`, compares 1000 props shallowly and re-runs one `Row`: 0.47 ms per click; sigil writes one text
node: 0.35 ms. Both include a layout of 1000 rows.

**Keyed moves.** Swap of rows 2 and 999: 4 node moves in both (React: 1 994). From the jfb table.

**Server rendering.** [ssr.ts](../bench/vs/ssr.ts) renders the `same` page to HTML in Node (effect/ui with the
`production` condition, so its development checks are off): effect/ui `HtmlServer.renderToHtml` 0.55 ms, sigil
`renderToString` 1.09 ms (median of 200, ~17 kB of HTML each). Both have the rest of a server story. effect/ui:
a per-request query cache with a time budget, serialised state, `HtmlHydrate.hydrate` adopting the server's
nodes, status codes and redirects from routes, and Vite prerendering. sigil: `renderDocument` and `renderPage`
(302 / 404 / 500, loader data encoded with each route's `schema`, deferred fields awaited and sent), `start`
adopting the server's nodes and redrawing only those that differ, server functions on Effect RPC whose forms
post without JavaScript (`sigil/fn`), single-flight writes, and `sigil({ server })` serving it all from Vite in
dev and from Node when built. Machine state is not sent yet, so a machine starts from its `initial`.

## Caveats

- One machine, one Chrome, headless; medians, no confidence intervals. The machine was busy with other work.
- effect/ui renders on a microtask and sigil synchronously. Timings include that one microtask for effect/ui;
  that is the real cost a user sees, and it also means effect/ui batches synchronous bursts while sigil runs
  each event.
- bench/dom builds every implementation with the same plain Vite config (no `@sigil/vite`), as before.
- effect/ui is marked unstable and moves fast; 4.2.0 is the version measured.
- "Idiomatic" is a judgement. effect/ui code follows its `ai-docs` guides (`h.lazy` for big lists, state in the
  component that owns it, events up through `onEmit`). The `-lazy` rows show what the optimisation buys.

## Server-sent events

Server-sent events reach a sigil app through a port ([port.ts](../packages/sigil/src/port/port.ts)): the
port is declared once with a Schema, the server serves it and the app reads it, and a machine state listens:

```ts
const quoteFeed = Port.make({ name: "quotes", incoming: QuoteUpdate })
Port.serve(quoteFeed, { path: "/api/quotes", events: () => quotes }) // the server's route
Port.layerEventSource(quoteFeed, "/api/quotes") // the app's side
// in the feed machine: Live listens, and holds where the connection is
.spawn(FeedState.Live, ({ self }) => quoteFeed.listen(self, (update) => FeedEvent.Received({ update })))
.spawn(FeedState.Live, ({ self }) => quoteFeed.status(self, (status) => FeedEvent.Link({ status })))
```

It is built on Effect's `HttpClient` and `Sse` parser, not on the browser's `EventSource`: each `data:` field is
JSON-decoded with the port's Schema (a bad event is reported as `SIGIL_PORT_REJECTED` and dropped), the
connection is open while a state listens, it reconnects on a `Schedule` with `Last-Event-ID`, its status
(`Connecting`, `Open`, `Reconnecting`, `Closed`) is machine state, and it runs in Node and in tests through any
`HttpClient` layer.

Measured:

- **Only the bound nodes change.** In the browser (measured 2026-12-14), the dashboard example receives prices
  from `Port.serve` on the Vite server ([quotesServer.ts](../examples/dashboard/src/quotesServer.ts)).
  [sse-check.ts](../bench/sse-check.ts): 11 events in 1.5 s, 33 DOM mutations (3 per event: two text nodes and
  one class), one open connection while `Live`, the connection closed on `Pause` (0 mutations while paused) and
  a new one on `Resume`.
- **Reconnection and status** are tested against a real Node HTTP server
  ([port-eventsource.test.tsx](../packages/sigil/test/port-eventsource.test.tsx)): a stream the server ends is
  opened again with `last-event-id`, and the machine hears `Connecting`, `Open`, `Reconnecting`, `Open`.

effect/ui and Effect Atom: Effect Atom reaches SSE through `AtomHttpApi`, which passes `sseOptions` to an
`HttpApi` client endpoint that streams events, and effect/ui can consume a Stream in a stream query. Both need
an `HttpApi` definition or a hand-written Stream; neither has a one-line URL-to-value helper, and a change
still re-runs the reading component's `view` (§1). This was read in the source
(`reactivity/AtomHttpApi.ts`), not benchmarked.

**Finding in Effect itself:** `Sse.decode`, `decodeSchema` and `decodeDataSchema` surface a `retry:` line as a
stream failure. By the SSE spec, `retry:` only sets the reconnection delay; servers commonly send it first, so a
consumer built on those channels drops the connection after the first event, so sigil's ports use `Sse.makeParser`.
Worth reporting upstream.
