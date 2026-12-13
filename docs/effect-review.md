# sigil through an Effect maintainer's eyes

> A dated review: it describes the code as of 2026-12-11 (signals were still an app API then). The current design is in [design.md](design.md).

Result first: sigil's synchronous signal core is the right call and should stay. The trouble is the seam between
that core and Effect. sigil runs Effects with `runFork` / `runForkWith` / `runSyncWith` at about fifteen call
sites. It interrupts fibers by hand from `onCleanup`, and it gives every component a flat `Scope.makeUnsafe()`
that it closes without waiting. The result is fibers and finalizers that outlive the Scope that `render` and
`Router.make` promise to honour. Scratch tests prove three such leaks and one Schema bug (see "Evidence"). They
all come from one design choice: **the owner tree does not carry a Scope tree**. Fix that, and most of the
other findings become a few lines each, for about 2.3 kB gzip.

**Status (second pass): every "change" except #6 is fixed**, each with a regression test that failed on the old
code for the reason given here and passes now (see "Fixed"). The real cost was +4.3 kB gzip on the router entry,
not +2.3 kB.

| rank | area                          | sigil today                                                                      | idiomatic Effect                                                                         | gain                                                                      | cost                                    | verdict           | status     |
| ---: | ----------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------- | ----------------- | ---------- |
|    1 | component lifetime            | flat `Scope.makeUnsafe()` per body, closed with `runFork(Scope.close)`           | child `Scope.forkUnsafe(parent)` per owner that runs Effects                             | finalizers awaited by `render`'s Scope; no leaks in SSR/tests             | ~0.5 kB; one Scope per Effect component | change            | fixed      |
|    2 | router fibers                 | preload loaders, preload timers and revalidations run as root or detached fibers | `FiberHandle` (navigation), `FiberMap` (preloads by href), `forkIn(routerScope)`         | dispose stops everything; app context (TestClock, Logger, Tracer) applies | ~1.5 kB                                 | change            | fixed      |
|    3 | `resource` / `action` / `sse` | `runForkWith(context)` + `onCleanup(() => runFork(Fiber.interrupt))`             | `FiberHandle.makeRuntime()` in the component Scope                                       | less code, awaited interruption, one way to bind a fiber                  | none beyond #1                          | change            | fixed      |
|    4 | router errors                 | `Cause.squash` + `instanceof`; `errorComponent` gets `error: unknown`            | `catchTag("Redirect")`, `Cause.findError`; `errorComponent` gets `Cause<ErrorOf<Route>>` | typed errors reach the UI; defects stay distinct                          | type plumbing                           | change            | fixed      |
|    5 | href printing                 | `String(value)` / `JSON.stringify` of decoded values                             | `Schema.encodeSync` of the same param/search schema                                      | round-trips any codec (proven bug)                                        | none                                    | change            | fixed      |
|    6 | router access                 | `inject(RouterKey)` throws at runtime                                            | `Router` as a `Context.Service` in the view's `R`                                        | missing router becomes a type error, like every other service             | small API change                        | change            | open       |
|    7 | observability                 | no spans; loaders are root traces; `logError` runs with an empty context         | `Effect.withSpan("sigil.navigate")`, loaders forked as children, `Effect.fn` names       | traces show navigation → beforeLoad → loaders                             | ~0 kB (tracer is already bundled)       | change            | fixed      |
|    8 | testability                   | `Effect.runFork(Effect.sleep(preloadDelay))` ignores provided services           | run in the router's context (falls out of #2)                                            | `TestClock` drives preload and pending timers                             | none                                    | change            | fixed      |
|    9 | loader cache                  | hand-rolled `Map` with `inFlight`, `staleTime`, `gcTime`, sweep                  | `Cache.makeWith({ timeToLive })` + `Cache.refresh` for SWR                               | less code, dedup for free                                                 | SWR/preload TTL split is awkward        | experiment        | experiment |
|   10 | machines                      | `actor.client.stop()` in `onCleanup`                                             | provide effect-machine's `ActorScope` = component Scope                                  | actor stop is awaited and ordered                                         | none                                    | change            | fixed      |
|   11 | SSE reconnect                 | `Stream.forever` with a fixed delay, no backoff, no status check                 | `Stream.retry`/`repeat` with a `Schedule` (jitter, cap) + `HttpClient.filterStatusOk`    | no hot reconnect loop on a 500                                            | none                                    | change            | fixed      |
|   12 | signals                       | own push-pull graph                                                              | `Atom` / `SubscriptionRef`                                                               | —                                                                         | Atom: ~29 kB gz vs 1 kB, slower reads   | keep              | kept       |
|   13 | component bodies              | `runSyncWith`, async body throws                                                 | keep sync; maybe `runFork` + poll for async bodies                                       | —                                                                         | —                                       | keep / experiment | kept       |

## Fixed

Each test below was run against the old code first and failed for the reason in its finding; then the fix was
applied, and the same test passes. The suite is green (93 tests) and so is `pnpm check`.

| finding | regression test                                                                                             |
| ------- | ----------------------------------------------------------------------------------------------------------- |
| 1       | `lifetime.test.ts` › closing the render Scope waits for a component's finalizers                            |
| 2       | `router.test.tsx` › closing the router Scope interrupts a preload's loader                                  |
| 3       | `lifetime.test.ts` › closing the render Scope waits for a resource's interruption / for an action in flight |
| 4       | `router.test.tsx` › an error component receives the Cause, typed failures apart from defects                |
| 5       | `router.test.tsx` › href encodes params and search with their Schema                                        |
| 7       | `router.test.tsx` › a navigation is traced: loaders run in spans under sigil.navigate                       |
| 8       | `router.test.tsx` › a preload waits preloadDelay on the app's Clock                                         |
| 10      | `machine.test.ts` › closing the render Scope waits for the actor's state work                               |
| 11      | `sse.test.ts` › a server error is retried with a growing delay                                              |

What changed:

- Each Effect component gets its own owner and `Scope.forkUnsafe(parentScope)`. Early removal closes it without
  waiting, and the rest goes to a `FiberSet` held by `render`'s Scope, which waits for it. `makeRuntime` is now
  an Effect that needs a `Scope`.
- `resource` and `action` use `FiberHandle.makeRuntime`, `sse` uses `forkScoped`, and `useMachine` uses
  `Machine.scoped` (`ActorScope`). All of them now need `Scope` in `R`, which every Effect body already has.
- The router is built in an `Effect.gen`. Navigations run in a `FiberHandle`, preload timers in a `FiberMap`
  keyed by href, and loaders in a `FiberMap` keyed by match id (that is also the dedup). Revalidations and preloads
  use `forkIn(routerScope)`, and errors are logged inside the fiber. `Router.dispose` is gone: the Scope does it.
- `Match.error` is now `Match.cause`, and `errorComponent` receives `{ cause, reset }`. `Redirect` and `NotFound`
  are found by tag (`Cause.findErrorOption` + `Predicate.isTagged`), and defects stay defects. The error type is
  `Cause<unknown>`, not `Cause<ErrorOf<Route>>`: a route's errorComponent also renders its children's errors,
  which are not known when the parent route is defined.
- `href` encodes params and search with `Schema.encodeUnknownOption`.
- SSE goes through `HttpClient.filterStatusOk`. Its delay doubles for each failure in a row (capped at 30 s) and
  resets when a connection succeeds. This is plain Ref arithmetic, not a `Schedule`, because the base delay
  changes at runtime with `retry:`. There is no jitter, so tests stay deterministic.
- Spans: `sigil.navigate` (with `href`), `sigil.beforeLoad` and `sigil.loader` (with `route`, `preload`).

Not done: #6 (the router as a `Context.Service`) was out of scope for this pass. Size (`bench/size/measure.ts`,
min+gzip): `sigil-router.ts` went from 38.8 kB to 43.1 kB. Browser check (headless Chrome) of notes and
dashboard: navigation, preload on hover, pending, search, admin redirect and sign-in, dialog with Escape, not
found, and dashboard Connect/Live/Pause/Resume/Disconnect all pass. There were no page errors; the only console
errors are favicon 404s.

## Evidence

The first-pass scratch tests are now the regression tests above. A fifth one (`router.settled` after dispose)
showed no bug, and I dropped that finding.

Bundle (min+gzip, `@sigil/vite`, built in isolation): signals alone 1.0 kB; signals + `resource`/`action` +
`makeRuntime` 13.7 kB; the same plus `FiberHandle`/`FiberMap`/`Scope.forkUnsafe` 16.0 kB; `Atom` + `AtomRegistry`
with one effect atom and one `Atom.fn` 28.9 kB. The router alone is 27.2 kB; router + `Cache` + `FiberHandle` +
`FiberMap` + `FiberSet` is 29.5 kB (+2.3 kB).

## 1. The owner tree should carry a Scope tree

`render/scoped.ts:13-21`:

```ts
runBody: (body) => {
  const scope = Scope.makeUnsafe()
  onCleanup(() => {
    Effect.runFork(Scope.close(scope, Exit.void))
  })
  return Effect.runSyncWith(Context.add(context, Scope.Scope, scope))(body)
}
```

Each component Scope is a root Scope. It is not linked to the Scope `mount`/`render` was given, nor to the
parent component's. Closing it is fire-and-forget. `mount`'s finalizer is `Effect.sync(dispose)`
(`scoped.ts:37`, `tree/host.ts:180`), so the outer Scope "closes" while every async finalizer below it is still
running (test 1). In a browser tab that rarely matters. It matters in tests (`it.scoped` ends while finalizers
still run, which makes the next test flaky). It matters for `renderToString` on a server (fibers of request N
still running during request N+1), for `Layer.launch` shutdown, and for the effect/ui island, whose unmount
relies on this exact promise.

The idiomatic version keeps everything synchronous on the hot path and only adds structure:

```ts
// Runtime = { context, scope }; the root scope is the one mount() received.
runBody: (body) => {
  const parent = inject(RuntimeKey)!.scope // nearest Effect-running ancestor
  const scope = Scope.forkUnsafe(parent, "sequential")
  onCleanup(() => {
    Effect.runFork(Scope.close(scope, Exit.void))
  }) // early removal: fine to not await
  provide(RuntimeKey, { context, scope }) // children fork from this one
  return Effect.runSyncWith(Context.add(context, Scope.Scope, scope))(body)
}
```

The outer `Scope.close` then awaits every child finalizer, because a forked Scope registers its own close on
its parent. Early removal (a `Show` toggling) stays fire-and-forget, as it should: the UI must not wait for
teardown. Cost: one extra Scope object per Effect component, none for plain components or `For` rows. I think
"the core is synchronous" is a real reason to keep `runSyncWith` for bodies, but it is an excuse for the flat
Scope: forking a Scope is synchronous.

## 2. Router fibers outside any Scope

`router/router.ts` has its own runtime: `run = Effect.runForkWith(services)` (`:209`). The problems:

- Loaders run as root fibers (`:328`) and are tied to the navigation only by a hand-written
  `Effect.onInterrupt(... Fiber.interrupt(fiber))` (`:340-352`). A preload skips that on purpose, so its
  loader survives `dispose` (test 3).
- The whole preload program is `run(Effect.ignore(program))` (`:669`). Nobody holds it.
- Stale-while-revalidate uses `Effect.forkDetach` (`:542`). On Discord, Tim's rule is: "never use
  Effect.forkDetach unless you are managing the fiber lifetimes manually". Nobody manages these.
- Preload timers are `Effect.runFork(Effect.sleep(...))` (`:686`) and the failure log is
  `Effect.runFork(Effect.logError(...))` (`:615`). Both run with the **default** context, not the app's.
  This is the root of #7 and #8.
- `current` is a hand-made FiberHandle (`:592`, `:602-606`), and `preloadTimers` a hand-made FiberMap.

```ts
const make = Effect.fnUntraced(function* (options) {
  const scope = yield* Scope.Scope
  const navigate = yield* FiberHandle.makeRuntime<R>() // new nav interrupts the old one
  const preloads = yield* FiberMap.makeRuntime<R, string>() // keyed by href
  const loads = yield* FiberMap.make<string>() // in-flight dedup by match id
  // preload: preloads(href, Effect.sleep(delay).pipe(Effect.andThen(preload(href))), { onlyIfMissing: true })
  // cancelPreload: FiberMap.remove(...)
  // revalidate: Effect.forkIn(revalidation, scope)
})
```

Gain: closing the router's Scope interrupts and awaits all of it. `TestClock` drives `preloadDelay` and
`pendingMs`. The app's Logger and Tracer apply. About 60 lines of bookkeeping (`inFlight`, `preloadTimers`,
`settledWaiters`, the manual `dispose`) go away. Cost: +1.5 kB gzip. Navigation becomes no slower: it was
already a fiber.

## 3. `resource`, `action`, `sse`: two ways to bind a fiber to a component

`fromStream` (`signal/effect.ts:52-62`) does it the idiomatic way, with `Effect.forkScoped`. `resource`
(`:23-49`), `action` (`:77-106`) and `sse` (`sse/sse.ts:129-160`) each capture `Effect.context()`, call
`runForkWith`, and interrupt with `onCleanup(() => Effect.runFork(Fiber.interrupt(fiber)))`. That is a second
way, and a worse one: interruption is not awaited (test 2), and each copy re-implements "latest wins".

```ts
export const action = Effect.fnUntraced(function* <
  Args extends ReadonlyArray<unknown>,
  A,
  E,
  R,
>(fn: (...args: Args) => Effect.Effect<A, E, R>) {
  const run = yield* FiberHandle.makeRuntime<R, E, A>() // in the component Scope
  const result = signal<AsyncResult.AsyncResult<A, E>>(AsyncResult.initial())
  return {
    result,
    pending: () => result().waiting,
    run: (...args: Args) => {
      const previous = result.peek()
      result.set(AsyncResult.waitingFrom(Option.some(previous)))
      run(fn(...args)).addObserver((exit) => {
        /* same as today */
      })
    },
  }
})
```

`resource` is the same with the `watch` calling `run`. `sse` becomes `fromStream(events(...).pipe(Stream.map(
AsyncResult.success)), AsyncResult.initial(true))` plus a `catchCause`. Gain: one way to bind a fiber, interruption
awaited by the Scope, and `onlyIfMissing` gives an "ignore while pending" (exhaust) mode for free. Cost: those
three functions now need `Scope` in `R`, which every Effect component body already has.

## 4. Typed errors are erased at the router

Routes carry `E` precisely (`route.ts:72-93`, `ErrorOf`), and the notes example uses `Schema.TaggedError`.
The router then throws that away. `settle` (`router.ts:424-437`) and `start` (`:608`) do
`Cause.squash(cause)` + `instanceof Redirect`, which folds defects and typed failures into one `unknown`.
`errorComponent` receives `error: unknown` (`route.ts:97-100`) and renders `String(error)`.

```ts
Effect.catchTag("Redirect", (r) => ...)          // control flow stays typed
Effect.catchCause((cause) => Effect.succeed({ _tag: "Failed", cause }))
errorComponent?: (props: { readonly cause: Cause.Cause<E>; readonly reset: () => void }) => FallbackChild
// in the page: Cause.findError(cause) for the typed E, Cause.hasDies for bugs
```

Gain: the error UI can `switch` on `_tag` with exhaustiveness, and a defect stops looking like a business
error. Tim's line, "This will ignore defects. Defects should not be ignored", applies to `squash` here. Cost: the
error component's prop type gets more precise (the nearest route's `E`). That is the price of the typed router
sigil already advertises.

## 5. Schema decodes the URL but does not encode it

`printHref` (`route.ts:371-393`) prints params with `String(value)`, and `encodeSearch` (`:296-312`) only
drops defaults, then `JSON.stringify`s the decoded `Type`. That works for `NumberFromString` by luck. It breaks
for any schema whose `Type` is not its own string form: `DateTimeUtcFromString` (test 5), `Option`s, brands with
transforms, `Schema.Class`. Fix: build the struct schema once and use `Schema.encodeSync` (or `encodeUnknownOption`)
to get the `Encoded` side, then stringify that. That is also what makes `href(decode(url)) === url` a property
you can test.

## 6. Router through `inject` instead of a service

`components.ts:36-51`: `useRouter`, `Link`, `Outlet` and `usePending` find the router with `inject`, and throw
`Error("needs a router")` at runtime. sigil works hard to type services (`View<T, R>`, `ServicesOf`,
`Router.make` requiring every page's services), so this is the one service that the compiler does not check.
Make `Router` a `Context.Service` built by `Router.layer({ root, history, pages })`. `Link` and `Outlet` then
`yield* Router` and carry it in `R`. `RouterView` stops needing to `provide(RuntimeKey, router.runtime)`
(`components.ts:154`), which today silently swaps the runtime under the pages. Cost: `Link` stops being a
service-free JSX component, which sigil's JSX rule (service-free only) makes awkward. That is a real trade-off,
so try it first.

## 7. Observability

There is no `withSpan` and no `Effect.fn` name anywhere in `packages/*/src`. A navigation is invisible to a
tracer. Its loaders are root fibers (#2), so each would be a separate trace even if the user added spans.
Component bodies run with `mount`'s context, so no parent span either. Suggested:
`navigation = Effect.fn("sigil.navigate")(...)` with `href`/`route` attributes, loaders forked with `forkChild`
under it (`Effect.withSpan("sigil.loader", { attributes: { route: route.id } })`), and `resource`/`action` keys as
span attributes. The tracer code is already in the bundle (every fiber carries a `ParentSpan` slot), so the cost
is a few hundred bytes of names.

## 8. Testability

The router reads `Clock` (`:322`, `:381`), so its cache already works with `TestClock`: good. But the preload
timer and the error log run with `Effect.runFork` and no context (`:615`, `:686`, `:701`, `:726-727`), so
`TestClock.adjust(preloadDelay)` does nothing and a test Logger never sees the error. That falls out of #2.

## 9. Loader cache vs `Cache`

`router.ts:217`, `:301-386`: a `Map<string, CacheEntry>` with `inFlight` dedup, two TTLs, `gcTime` and a
manual `sweep` on each navigation. `Cache.makeWith({ lookup, capacity, timeToLive: (exit, key) => ... })`
gives dedup, TTL per exit (failures expire at once) and `Cache.refresh` for SWR. The mismatch: the TTL differs
by who loaded the entry (preload vs navigation), and SWR wants "stale but still served". That splits into
`timeToLive = gcTime` plus a `loadedAt` in the value. Worth an experiment, not a rewrite: the hand-rolled one is
correct apart from the lifetime issues in #2.

## 10. Machines

`machine/signal.ts:53-68` spawns the actor with the component's context, then stops it with
`actor.client.stop()` in `onCleanup`. The doc admits that stopping is asynchronous. effect-machine reads an
`ActorScope` service (`effect-machine/dist/actor.js:44`, `:668`): provide the component Scope as `ActorScope` and
the actor stops when that Scope closes, awaited by #1. Delete the `onCleanup`.

## 11. SSE reconnect

`sse/sse.ts` concatenates `connection` with a fixed `wait` and repeats forever (`Stream.forever`). It has no
backoff, no jitter and no cap. As far as I can tell from `HttpClient.execute`, a non-2xx response is not an error
either. A 500 or a login HTML page then gets parsed into no events and reconnects every second, silently. Use
`HttpClient.filterStatusOk`, and a `Schedule` whose delay reads the `retry:` Ref
(`Schedule.exponential` capped, `Schedule.jittered`). The `Sse.makeParser` choice and the Schema decoding are
good.

## Where sigil is already right

- **The synchronous signal core.** 1.0 kB gzip, no Effect on the read path, no registry lookup per read. `Atom`
  would cost ~28 kB more and an `AtomRegistry` indirection on every read and write, for features (keep-alive,
  families, serialization) a fine-grained renderer does not need. `SubscriptionRef` is the wrong tool for a
  `For` row binding. Keep this; the notes `Session` (a signal inside a `Context.Service`) is a fine bridge.
- **Synchronous component bodies** (`runSyncWith`). Building DOM must not yield. Loading belongs in `resource`.
- **Reusing Effect's pieces**: `AsyncResult`, FindMyWay, `HttpClient` + `Sse`, Schema for params/search, `Clock`
  in the cache.
- **kit and terminal** are idiomatic: work owned by a machine state, listeners as `Effect.callback` with a
  cleanup, `acquireRelease` for raw mode, `Queue.sliding(1)` + `forkScoped` for repaint coalescing.
- **The app edge**: `Layer.launch(Layer.effectDiscard(render(...)))` and services checked through `View<T, R>`
  are exactly the "run once at the edge" shape.

## If I rewrote the core

```
signals (sync, owner tree)   ── unchanged
       │
owner ──┬─ plain owner (rows, regions): no Scope
        └─ effect owner (component with an Effect body):
             scope = Scope.forkUnsafe(parentEffectOwner.scope)   ← root = mount's Scope
             body  = runSyncWith(context + scope)
             resource/action/sse/fromStream = FiberHandle in scope
             useMachine = ActorScope = scope
Router = Context.Service, Router.layer(...)
   nav: FiberHandle + Effect.fn("sigil.navigate")
   preloads: FiberMap<href>; loaders: forkChild under the nav span
   cache: Cache.makeWith (experiment); revalidate: forkIn(router scope)
   errors: Cause<E> to errorComponent; Redirect via catchTag
   href: Schema.encode
```

One rule replaces fifteen `run*` calls: **every fiber is forked into the Scope of the owner that started it**. The
only `run*` calls left are `runSyncWith` for bodies and `runFork(Scope.close)` for early removal. Both are
synchronous edges where Effect is entered, which is where Tim's "run once at the edge" puts them.
