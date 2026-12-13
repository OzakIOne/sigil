# Developer experience: sigil, effect/ui, TanStack Router + React, Solid 2

Good DX is a short, readable feedback loop: an edit shows up fast, a mistake is caught early with a message that
names the fix, and behaviour can be observed and tested without clicking through a browser. That is what lets
anyone change something, check it and iterate. The visual version with charts is [dx.html](dx.html); both come
from [results.json](../scripts/dx/results.json), written by the scripts in [scripts/dx/](../scripts/dx).

Stacks: sigil (this repo), `effect/ui` from effect 4.2.0, TanStack Router 1.171 + React 19, Solid 2.0 +
@solidjs/router 2.0. Measured 2026-12-13 on an AMD Ryzen 5 3600, Node 26.13, headless Chrome, on a machine
shared with other work (timings ±15%). sigil's HMR row was re-run on 2026-12-13 with
[hmr.ts](../scripts/dx/hmr.ts) (202 ms, full reload); the other stacks' HMR rows come from the 2026-12-10 run, as
their code did not change.

## What was measured

The same small app in each stack ([scripts/dx/apps/](../scripts/dx/apps)): a root layout with a link, a
`/notes/:id` route whose loader returns a note, and a page that shows the title, a counter and a dialog. Each
app type-checks with TypeScript 7 and runs under Vite 8. sigil's counter is a value machine
(`valueMachine`), read with `counter.select`.

| Script                                           | Measures                                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| [measure.ts](../scripts/dx/measure.ts)           | agent docs, runtime exports, framework names used, tsc time, the six mistakes                            |
| [probes/](../scripts/dx/probes)                  | one file per mistake per stack for tsc; [probes/runtime/](../scripts/dx/probes/runtime) for the rest     |
| [hmr.ts](../scripts/dx/hmr.ts)                   | edits the page component in a running dev server and watches headless Chrome: reload or swap, state kept |
| [render.ts](../scripts/dx/render.ts) (`pnpm dx`) | writes `docs/dx.html` from `results.json`                                                                |

Rows marked _(not measured)_ were read from docs, package contents and code.

## Scores

| Aspect                                | sigil                                                           | effect/ui                                     | TanStack + React                                   | Solid 2                                         |
| ------------------------------------- | --------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| Scaffold _(not measured)_             | none: copy `examples/notes`                                     | none documented: copy fixtures                | upstream CLI (`create-tsrouter-app`)               | upstream CLI (`npm create solid`)               |
| HMR, edit the page component          | full reload, counter lost                                       | full reload, counter lost                     | full reload, counter lost¹                         | hot swap, no reload, counter lost               |
| Edit to visible update                | 180 ms                                                          | 215 ms                                        | 154 ms                                             | 73 ms                                           |
| Type-check the app                    | 384 ms                                                          | 352 ms                                        | 220 ms                                             | 192 ms                                          |
| Framework names imported              | 15                                                              | 14                                            | 10                                                 | 7                                               |
| Agent docs shipped                    | 1 file, ~6.4k tokens                                            | 107 files, ~81k tokens                        | 16 files, ~42k tokens                              | 8 files, ~55k tokens                            |
| Devtools _(not measured)_             | event log with trace ids, MCP server (`sigil/devtools`)         | `@effect/ui-devtools` + MCP                   | React DevTools, router devtools                    | devtools hook, coded diagnostics with doc links |
| Test without a DOM _(not measured)_   | `simulate` for machines, tree host, memory history, `TestClock` | `Story` drives `update`; `TestClock` in Plays | `router.load()` without a DOM; components need one | `createRoot` for signals; components need a DOM |
| Runtime exports to know               | 68                                                              | 641                                           | 149                                                | 288                                             |
| Mistakes caught before runtime (of 6) | 5                                                               | 3 (+2 impossible by design)                   | 2 (+1 impossible)                                  | 2                                               |
| Mistakes that fail silently (of 6)    | 1                                                               | 1                                             | 2                                                  | 2                                               |
| Messages that name the fix            | 3 of 5                                                          | 2 of 3                                        | 2 of 3                                             | 4 of 4, and links docs                          |

¹ `@vitejs/plugin-react` (Fast Refresh) is not installed in this repo. With it React keeps component state; that
was not measured. Solid's hot swap fell back to a full reload while the page imported `paths` from the router
module (an import cycle); the measured app reads `useParams<{ id: string }>()` instead.

Exports count each runtime name of `sigil/signal`, `sigil/dom`, `sigil/router`, `sigil/machine` and
`@sigil/kit` (and the matching packages of each stack), with namespaces such as `Route.*` expanded one level.
Agent docs count the Markdown files an agent finds in the installed packages (`AGENTS.md`, `SKILL.md`, …), at
four bytes a token.

Reading the table:

- **sigil is worse on the edit loop.** It has no scaffold and no HMR: every component edit reloads the page and
  loses state, like effect/ui. Solid is the only stack that swaps a component without a reload.
- **sigil's tsc time is the highest** (384 ms), just above effect/ui; both pull Effect's types. React and Solid
  check in about half to 60% of the time. Effect's language-service plugin was off for every stack, so this is
  the type cost alone.
- **Testing** is where Effect-based stacks lead: loaders and machine state work are Effects, so `TestClock`
  moves time, and machines are tested with `simulate` without rendering. Since app state lives only in machines,
  a component's behaviour is its machine's transitions. effect/ui goes furthest (`Story.explore` checks every
  order of messages).
- **Observability is no longer a gap.** With `EventLog.layer()` sigil records each navigation, loader, reload,
  invalidation, machine transition and diagnostic, with its Effect span's trace id. `Devtools.layer` serves that
  log to agents over MCP (`get_log`, `get_trace`, `get_diagnostics`). It has no in-page inspector, unlike
  effect/ui and React.
- **Runtime reports have codes and a fix.** Each one starts with its code (`[SIGIL_NO_ROUTER]` …), then says
  where (`in:`) and what to do (`fix:`); the errors table in
  [packages/sigil/AGENTS.md](../packages/sigil/AGENTS.md) lists them all. Some catch slow or wasteful code while
  it runs: `SIGIL_DUPLICATE_LOAD` (one lookup run twice at once), `SIGIL_LOADER_WATERFALL` (a slow
  `beforeLoad` that holds every loader) and `SIGIL_HYDRATION_MISMATCH` (the browser built another view than the
  server drew). The reports do not link docs, as Solid's do.

## Six mistakes

Each mistake is written once per stack; tsc runs on [probes/<stack>/](../scripts/dx/probes) and the runtime
ones run under vitest + happy-dom ([probes/runtime/](../scripts/dx/probes/runtime), `vitest --config
scripts/dx/vitest.config.ts`). "Names the fix" means the message says what to write instead.

| Mistake                           | sigil                            | effect/ui                                  | TanStack + React                    | Solid 2                        |
| --------------------------------- | -------------------------------- | ------------------------------------------ | ----------------------------------- | ------------------------------ |
| Typo in a link's target route     | tsc, 62 chars, "Did you mean"    | tsc, 225 chars, "Did you mean"             | tsc, 116 chars, "Did you mean"      | tsc, 302 chars, "Did you mean" |
| Typo in a loader data field       | tsc, 103 chars                   | tsc, 121 chars                             | tsc, 103 chars                      | tsc, 103 chars                 |
| `div` inside `ul`                 | tsc, 338 chars, names `li`       | not caught                                 | silent                              | silent                         |
| Service / context not provided    | tsc, 620 chars, does not name it | tsc, 531 chars, does not name it           | silent: renders nothing             | runtime error, names the fix   |
| Route data read outside its route | tsc, 979 chars, does not name it | impossible: a page gets its route as props | error component: "Invariant failed" | silent: `undefined`            |
| Reactive value read once          | **silent**                       | impossible: `view` reruns                  | impossible: the component rerenders | dev warning with a doc link    |

"Reactive value read once" is writing `h.p(counter.select((s) => s.value)())` instead of passing the accessor,
`h.p(counter.select((s) => s.value))`: the call reads the state once while the view is built, so the text never
updates.

Where sigil is worse:

- **The read-once mistake is silent.** It shows the first value forever, with no warning. Solid detects the
  same mistake (`STRICT_READ_UNTRACKED`) and links a repair guide. This is the first mistake someone coming from
  React makes.
- **Two type errors are long and do not name the fix.** A missing service ends in
  `Type 'Notes' is not assignable to type 'never'` after 620 characters of `Effect` signatures, longer than
  effect/ui's 531. The errors table documents it as `SIGIL_MISSING_SERVICE`, but tsc does not print that code.
  Giving a page the wrong route's match prints both `MatchHandle` types in full (979 characters) before the line
  that matters: the `data` types differ.

Where sigil is better:

- The content model catches `div` in `ul` at compile time; no other stack does.
- A missing service and route data read outside its route are compile errors: a page only receives its own
  route's match, and `render` and `Router.make` require every service the views, pages and loaders yield.
- [forbidden/](../forbidden) holds 28 mistakes that must not compile, each with its expected error;
  `node scripts/proofs.ts` (part of `pnpm check`) fails when one compiles. They include an app creating its own
  writable state, writing to a projection, a link with a wrong param, a typed component failure no `recover`
  handles, and a handler whose Effect can fail.
- A component body's typed errors are in its view's type (`View<T, E, R>`); `render` and pages only take views
  whose `E` is `never`, so each failure is handled with `recover` or an error boundary.
- `hydrate` adopts the server's HTML; a mismatch warns and redraws only the nodes that differ.
- The API is the smallest to learn (68 runtime exports vs 149–641), and its agent docs are one file of about 6.4k
  tokens, against 42k–81k for the others.

## Next steps

Ordered by what the study says hurts most:

1. **Warn on a read-once value** in a component body (dev only), as Solid does: an accessor read with no observer
   while a component builds, skipping `untrack`. `For` keys and the router read untracked on purpose, so they
   must not warn.
2. **Shorter type errors that name the fix**: a branded requirement for a missing service at
   `Layer.launch`/`runFork`, as `renderUnsafe` already does ("needs `render` (a scoped Effect) to provide":
   `Notes`), and a page/route mismatch that names both routes.
3. **Component HMR**: re-run a changed component under its owner, keeping its machines' state and the router's
   matches; Solid shows it is possible with fine-grained reactivity.
4. **A scaffold** (`pnpm create sigil`) that writes the notes example's shape: `main.tsx`, `routes.tsx`, one page,
   the Vite plugin, `tsconfig.json` with the right options.
5. **Doc links in reports**: each code could point to its row in the errors table, like Solid's
   `[STRICT_READ_UNTRACKED] … agent repair guide: …`.
