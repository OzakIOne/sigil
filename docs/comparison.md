# sigil, effect/ui, TanStack Router + React, and Solid 2

The same small apps, written the idiomatic way in four stacks and measured the same way: sigil, `effect/ui`
(effect 4.2.0), TanStack Router 1.171 + React 19.3, and Solid 2.0.5 + `@solidjs/router` 2.0.1. Every number
comes from a script in [bench/](../bench) that you can rerun. The research behind sigil's design, with source
references, is in [`research/`](research/):

| Document                                              | Covers                                                                                       |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [effect-ui.md](research/effect-ui.md)                 | Effect UI internals: TEA components, VDOM per component, Router, Query, DevTools, tests      |
| [tanstack-router.md](research/tanstack-router.md)     | TanStack Router: route tree, navigation lifecycle, every default, search params, typing cost |
| [ecosystem.md](research/ecosystem.md)                 | Map of ~40 projects: Effect frontends, signal frameworks, TEA family, routers                |
| [effect-primitives.md](research/effect-primitives.md) | Effect HttpRouter, FindMyWay, HttpApi, Atom as signals, runtime costs, benchmarks            |
| [state-machines.md](research/state-machines.md)       | zag-js, Ark UI, XState v5, effect-machine, TEA vs statecharts                                |
| [solid-and-atom.md](research/solid-and-atom.md)       | Solid 2 and Effect Atom in depth                                                             |

Measured 2026-12-14 on one machine: AMD Ryzen 5 3600 (12 threads),
62 GB RAM, headless Chrome 158, Node 26.13. The machine was shared with other work. **Treat gaps under 10% as noise**; medians, no confidence intervals.

## Summary

| Metric                                         | sigil                                  | effect/ui                     | TanStack + React 19            | Solid 2                  | How measured                                                                     |
| ---------------------------------------------- | -------------------------------------- | ----------------------------- | ------------------------------ | ------------------------ | -------------------------------------------------------------------------------- |
| jfb: create 1k rows (vanilla 39.4 ms)          | 49.5 ms                                | 46.7 ms                       | 45.4 ms                        | **41.6 ms**              | [run.ts](../bench/run.ts)                                                        |
| jfb: create 10k rows (vanilla 398 ms)          | 493 ms                                 | 440 ms                        | 573 ms                         | **415 ms**               | [run.ts](../bench/run.ts)                                                        |
| jfb: select row                                | **0.1 ms**                             | 0.9 ms                        | 0.8 ms                         | 0.3 ms                   | [run.ts](../bench/run.ts)                                                        |
| jfb: swap rows                                 | 5.1 ms                                 | 4.8 ms                        | 41.4 ms                        | **3.9 ms**               | [run.ts](../bench/run.ts)                                                        |
| jfb: heap after 1k rows (vanilla 1.7 MB)       | 3.7 MB                                 | 4.3 MB                        | 4.7 MB                         | **3.6 MB**               | [run.ts](../bench/run.ts)                                                        |
| DOM writes for one counter click               | 1 text node                            | 1 text node                   | 1 text node                    | 1 text node              | [granularity.ts](../bench/vs/granularity.ts)                                     |
| Code re-run per click, count lifted two levels | **1 accessor**                         | 4 views, one builds 1000 `li` | 3 memoised components          | **1 JSX expression**     | [granularity.ts](../bench/vs/granularity.ts)                                     |
| Click, counter beside 1000 items (one comp.)   | **0.04 ms**                            | 0.16 ms                       | 0.25 ms                        | 0.05 ms                  | [granularity.ts](../bench/vs/granularity.ts)                                     |
| Heap for 10 000 bound text nodes               | **0.57 MB**                            | 2.82 MB                       | 2.92 MB                        | 5.35 MB                  | [granularity.ts](../bench/vs/granularity.ts)                                     |
| Bundle, counter (min+gzip)                     | 44.3 kB                                | 59.2 kB                       | 65.9 kB                        | **11.4 kB**              | [measure.ts](../bench/size/measure.ts) `--app`                                   |
| Bundle, list + form                            | 44.9 kB                                | 59.6 kB                       | 66.2 kB                        | **21.7 kB**              | [measure.ts](../bench/size/measure.ts) `--app`                                   |
| Bundle, two-route app with a loader            | 61.6 kB                                | 111.6 kB                      | 92.8 kB                        | **22.4 kB**              | [measure.ts](../bench/size/measure.ts) `--app`                                   |
| Cold first render, counter                     | 40 ms                                  | 44 ms                         | 43 ms                          | **33 ms**                | [startup.ts](../bench/vs/startup.ts)                                             |
| Cold first render, 1000 rows                   | 69 ms                                  | 62 ms                         | 67 ms                          | **47 ms**                | [startup.ts](../bench/vs/startup.ts)                                             |
| Code, list + form app (lines / tokens)         | 104 / 745                              | 78 / 609                      | 66 / 399 (no JSX)              | **63 / 389**             | [ceremony.ts](../bench/vs/ceremony.ts)                                           |
| Hovering a link, router defaults               | **fetches code and data**              | nothing                       | nothing                        | nothing                  | [routing.ts](../bench/vs/routing.ts)                                             |
| Click → page after 400 ms hover (data 300 ms)  | **4 ms**                               | 323 ms                        | 308 ms                         | 305 ms                   | [routing.ts](../bench/vs/routing.ts)                                             |
| While a slow page loads (default)              | old page, pending at 1 s               | new page, "Loading…" at once  | old page, pending added at 1 s | old page, no indicator   | [routing.ts](../bench/vs/routing.ts)                                             |
| Types: `div` inside `ul`                       | **caught**                             | compiles                      | compiles                       | compiles                 | [types.ts](../bench/vs/types.ts), [types.solid.tsx](../bench/vs/types.solid.tsx) |
| Types: missing route param                     | caught                                 | caught                        | caught                         | caught (`paths.items()`) | same                                                                             |
| Types: wrong param / search type               | caught                                 | caught                        | caught                         | caught                   | same                                                                             |
| Types: dependency never provided               | **caught** (`render`, `Router.layer`)  | **caught** (mount Layer)      | **caught** (router context)    | compiles                 | same                                                                             |
| Types: route data read outside its route       | **caught** (a page gets its own match) | prevented (route as props)    | compiles                       | compiles                 | same                                                                             |

**Where sigil loses.** Solid 2 creates rows fastest and ships the smallest bundles. Every sigil app carries
Effect and Schema, because its state is machines with Schema states: a counter is 44.3 kB, 15 kB under
effect/ui's and 4× Solid's. sigil creates and appends rows slowest of the four (49.5 ms for 1k), starts 1000
rows 7 ms after effect/ui, and its list + form app is the longest: each piece of state is a machine with a
Schema and named events. **Where it wins:** one function re-run per change at 0.04 ms a click, the fastest
select, the least heap for bound text and level with Solid on the jfb table, the only `ul`/`li` content-model
check, services checked at compile time like effect/ui's, every change a named event in one log, a smaller
routed app than effect/ui's and React's, and the only router that preloads on hover by default.

## Rerun

```sh
cd bench/dom && nix develop ../.. -c pnpm exec vite build && nix develop ../.. -c pnpm exec vite build --mode router
nix develop ../.. -c pnpm exec vite preview --port 4173    # in its own terminal; stop with pkill -f "[p]ort 4173"
nix develop -c node bench/run.ts --impls=vanilla,sigil,solid,effectui,react --runs=9
nix develop -c node bench/vs/granularity.ts --runs=15
nix develop -c node bench/vs/startup.ts --runs=9
nix develop -c node bench/vs/routing.ts --runs=5
nix develop -c node bench/size/measure.ts --app        # add --plain to build without @sigil/vite
nix develop -c node bench/vs/ceremony.ts
```

The apps: `bench/vs/{counter,todo,router,granularity}.{sigil,effectui,react}.ts` and `*.solid.tsx`, plus
`bench/dom/src/*` for the js-framework-benchmark (jfb) table. React code uses `createElement` (the repo's JSX
is sigil's); Solid files are compiled by `vite-plugin-solid`, which [vite.config.ts](../bench/dom/vite.config.ts)
limits to `*.solid.tsx`. Those files carry a `/** @jsxImportSource @solidjs/web */` pragma, so the repo-wide
`tsc --noEmit` checks them with Solid's JSX types; no separate tsconfig.

## 1. DOM operations (jfb)

Median of 9, GC before each sample, timed from the call to a forced layout. Solid and React flush
synchronously (`flush()`, `flushSync`); effect/ui is awaited through its microtask.

| operation (ms)        | vanilla |  sigil | Solid 2 | effect/ui | React 19 |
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
| node moves for a swap |       4 |      4 |       4 |         4 |    1 994 |

Solid ([solid.solid.tsx](../bench/dom/src/solid.solid.tsx): a signal per label, keyed `<For>`, selection as a
`createProjection`) is within 10% of vanilla everywhere but select and clear, and 1–27% ahead of sigil
everywhere but select. sigil's table is one machine whose rows are read through `project`; it has the fastest
select of the four, beats effect/ui and React on update, and holds as much heap as Solid. React's swap
re-inserts 1994 nodes.

## 2. Update granularity

The page: a header, 1000 static items and a counter two components below the page
([granularity.ts](../bench/vs/granularity.ts)). All four write exactly one text node per click; what differs
is the work before the write. React uses `memo` and `useCallback` (the idiomatic baseline); `-lazy` is the
opt-in that skips an unchanged list (`h.lazy` in effect/ui, `useMemo` in React).

| shape (ms per click)     |             sigil |                     effect/ui |                React 19 |             Solid 2 |
| ------------------------ | ----------------: | ----------------------------: | ----------------------: | ------------------: |
| nested (counter owns it) | 0.04 (1 accessor) |                 0.05 (1 view) |      0.08 (1 component) | 0.05 (1 expression) |
| lifted two levels        | 0.04 (1 accessor) | 0.19 (4 views; lazy: 0.06, 3) |     0.09 (3 components) | 0.04 (1 expression) |
| same component as list   | 0.04 (1 accessor) | 0.16 (2 views; lazy: 0.05, 1) | 0.25 (2; useMemo: 0.09) | 0.05 (1 expression) |
| 1000 row components      | 0.35 (1 accessor) |           0.47 (page + 1 row) |     0.58 (page + 1 row) | 0.51 (1 expression) |

Each click includes a forced layout (1000 rows in `rows`, which dominates there). sigil's count is a machine:
a click sends an event to the actor, the transition makes the next state, and `select` writes the one text
node; that costs the same as Solid's signal write (0.04–0.05 ms; it was ~0.1 ms more on 2026-12-13). 100 clicks
in one task batch into one render in effect/ui, React and Solid, except effect/ui's `lifted` (12.5 ms: it
renders dirty ancestors first); sigil runs each event (0.8–1.2 ms for 100, 4.4 ms in `rows`). Heap retained by
the static 1000-item page: sigil 0.21 MB, Solid 0.27, effect/ui 0.43, React 0.50. For 10 000 text nodes bound
to one projected list, sigil retains 0.57 MB (signals are made for the properties that are read); a signal
each in Solid is 5.35 MB.

## 3. Bundle size

Each app built alone as an application by Vite 8 with `@sigil/vite`'s tree-shaking settings
([measure.ts](../bench/size/measure.ts)), all chunks, min+gzip. Building React and Solid without `@sigil/vite`
(`--plain`) changes them by under 0.1 kB.

| app                  | sigil | effect/ui | TanStack + React 19 | Solid 2 |
| -------------------- | ----: | --------: | ------------------: | ------: |
| counter              |  44.3 |      59.2 |   65.9 (React only) |    11.4 |
| list + form          |  44.9 |      59.6 |   66.2 (React only) |    21.7 |
| two-route app, in kB |  61.6 |     111.6 |                92.8 |    22.4 |

sigil and effect/ui share a floor: the Effect runtime and Schema. sigil's machines and their actor add a few kB.

The two-route app ([router.sigil.ts](../bench/vs/router.sigil.ts) and its siblings): `/` and `/items/:id` with
a number param, a `tab` search param with a default, data that waits a configurable delay, and the item page in
its own chunk. effect/ui has no loaders, so its page reads a `Query`. The Solid todo is 10 kB above its counter
because of `createStore`. sigil's two-route app is 17 kB above its counter: the router, `Route` and the item
page's lazy chunk.

## 4. Cold startup

Fresh browser context per sample, served by `vite preview`; time from navigation to the app's content in the
DOM. Median of 9.

| page        | sigil | effect/ui | React 19 | Solid 2 | sigil ×4 CPU | effect/ui ×4 | React ×4 | Solid ×4 |
| ----------- | ----: | --------: | -------: | ------: | -----------: | -----------: | -------: | -------: |
| counter     |    40 |        44 |       43 |      33 |          126 |          132 |      135 |       67 |
| list + form |    43 |        42 |       46 |      29 |          131 |          138 |      139 |       69 |
| 1000 rows   |    69 |        62 |       67 |      47 |          229 |          204 |      210 |      144 |

Vanilla renders 1000 rows in 23 ms (68 ms at ×4). sigil loads less JavaScript than effect/ui (143 kB
uncompressed against 187 kB) and starts the counter and list apps as fast as effect/ui and React; on 1000 rows
it is 7 ms behind effect/ui (not profiled).

## 5. Routing defaults

[routing.ts](../bench/vs/routing.ts) drives the two-route app with each router's defaults.

| stack               | hover "Item 42" for 500 ms | click, data takes 2 s (ms after click)                  |
| ------------------- | -------------------------- | ------------------------------------------------------- |
| sigil               | page chunk + 1 loader run  | 0 Home → 1003 "Loading…" → 2005 item                    |
| effect/ui           | nothing                    | 7 page with "Loading…" → 2022 item                      |
| TanStack + React 19 | nothing                    | 0 Home → 1003 Home + "Loading…" → 2007 item             |
| Solid 2             | nothing                    | 0 Home → 2004 item (no indicator unless `useIsRouting`) |

So after a hover, a sigil click renders in 4 ms; the others take the full data time (305–323 ms for 300 ms of
data). Each can opt in (read in the docs, not measured): TanStack `defaultPreload: "intent"`, Solid
`preloadLinks: intentPreload()`, effect/ui a `Router.prefetch` declaration listing each route's pages. The cost
of sigil's default: every hover fetches, including links never clicked.

## 6. Types

A caught mistake carries `@ts-expect-error` in [types.ts](../bench/vs/types.ts) or
[types.solid.tsx](../bench/vs/types.solid.tsx); `tsc --noEmit` passing proves every row.

| mistake                   | sigil                              | effect/ui            | TanStack + React                                | Solid 2                                                 |
| ------------------------- | ---------------------------------- | -------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| `div` inside `ul`         | caught                             | compiles             | compiles                                        | compiles                                                |
| text inside `input`       | caught                             | caught               | compiles, throws when rendered                  | compiles                                                |
| missing route param       | caught                             | caught               | caught                                          | `paths.items()`: caught; `href={paths.items}`: compiles |
| wrong param / search type | caught                             | caught               | caught                                          | caught                                                  |
| route that doesn't exist  | n/a (routes are values)            | caught               | caught                                          | caught                                                  |
| dependency never provided | caught (`render`, `Router.layer`)  | caught (mount Layer) | router context: caught; React context: compiles | compiles, throws when built                             |
| route data outside route  | caught (a page gets its own match) | n/a (route as props) | compiles, throws at runtime                     | compiles, reads `undefined`                             |

## 7. Code size

[ceremony.ts](../bench/vs/ceremony.ts): non-blank lines outside comments, and tokens.

| app         | sigil     | effect/ui | React 19 (`createElement`) | Solid 2  |
| ----------- | --------- | --------- | -------------------------- | -------- |
| counter     | 25 / 163  | 22 / 182  | 12 / 81                    | 9 / 70   |
| list + form | 104 / 745 | 78 / 609  | 66 / 399                   | 63 / 389 |

sigil is the longest: each piece of state is a machine with a Schema, named events and transitions, where
React and Solid set a value in a handler. Like effect/ui's Model and messages, it buys a log of every change
(the event log, served to agents over MCP) and state that can be encoded.

## Not measured

Read from docs and source, not benchmarked.

| (not measured)       | sigil                                                                                           | effect/ui                                          | TanStack + React 19                       | Solid 2                                       |
| -------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------- | --------------------------------------------- |
| SSR / streaming      | `renderDocument`, `renderPage` (status, redirects, router state, deferred fields), no streaming | `renderToHtml`, prerender, per-request query cache | SSR and streaming (React, TanStack Start) | `renderToString`, `renderToStream`            |
| Hydration            | `start`, router state transfer, repairs only differing nodes                                    | `HtmlHydrate.hydrate` with state transfer          | `hydrateRoot`, router dehydration         | `hydrate`, async reads adopted                |
| Server functions     | `ServerFn.make` on Effect RPC; `fn.form` posts without JS                                       | none (HttpApi endpoints)                           | `createServerFn`; `.url` as a form action | `"use server"`; `formAction` posts without JS |
| Navigation blocking  | `Router.block`, Back included                                                                   | `Router.blocked` subscription                      | `useBlocker`                              | `useBeforeLeave`                              |
| Live data            | ports over SSE or WebSocket with a typed status; live loader keys                               | stream queries, `reconnecting`                     | TanStack Query add-ons                    | `liveQuery` with a `status()`                 |
| Ecosystem size       | none                                                                                            | small, new                                         | largest                                   | medium                                        |
| Typed errors         | view `E`, `recover`, `AsyncResult<A, E>`, loader `E`, server function errors                    | typed Query and Command errors                     | thrown, `unknown`                         | thrown, `<Errored>` untyped                   |
| Dependency injection | one Layer at mount, checked                                                                     | Layers per component, checked                      | typed router context, React context       | context, checked at runtime                   |
| Cancellation         | fiber interruption everywhere                                                                   | fiber interruption                                 | `AbortController` given to loaders        | superseded async computations, `onCleanup`    |

## What sigil takes from whom

| From            | Keep                                                                                      | Change                                                                  | Leave out                                       |
| --------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| Effect UI       | Schema routes and search, `AsyncResult`, Layers for DI, every change a named Schema event | VDOM → signals; Model + `update` → statecharts; flat union → route tree | Commands for local work (a state's `.task`)     |
| TanStack Router | the navigation lifecycle, match id, timing defaults, `<Outlet/>`, `redirect`/`notFound`   | intent preload **on**; AbortControllers → fibers; typed `E`             | generated route tree, `Register`                |
| Solid           | owner tree, push-pull graph, keyed `For`, `Show`, `selector`                              | async memos → `query.use` fibers                                        | the compiler (for now: it is why Solid wins §1) |
| Effect Atom     | `AsyncResult` with `waiting` and the previous value                                       | —                                                                       | Atom per binding (slower, glitches unbatched)   |
| zag-js          | machine / connect / anatomy split, controlled props                                       | cleanup functions → Effects in a state Scope                            | its DOM utilities                               |
