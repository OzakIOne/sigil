# sigil through an Effect maintainer's eyes

> A dated review: it describes the code as of 2026-12-11 (signals were still an app API then). The current design is in [design.md](design.md).

Result first. The signal graph, the synchronous Effect bodies and `View<Tag, R>` are right, and I would keep
them. Where Effect stops at the edge of sigil's own machinery, it leaks. Findings 1 to 5 and the Tabs bug are
now fixed (see [Fixed](#fixed)); the sections below describe the code as it was reviewed. The biggest problems:

1. A component body is an Effect, but its failures never become a `Cause` that the UI can render. One async
   body kills the whole render, and a page that dies leaves a blank page while its `errorComponent` never
   shows.
2. sigil has two dependency-injection systems. The Effect `Context` is frozen when `render` runs, so a
   component can't provide a service to its subtree. That is why sigil had its own `provide`/`inject`, and
   why reading the router was a runtime error instead of a type error.
3. The router hand-rolls a cache, a waiter list, a history and a scroll restorer that Effect already ships
   (`Cache`, `Latch`, scoped Layers). The hand-rolled history leaks its `popstate` listener.

Every claim marked (Tn) was proven with a scratch test. All 7 passed against the current code; the file is
kept outside the repo at `/tmp/claude-1000/-tmp-dsh-claude-cli-Mv1qwJ/5a2333e4-f53f-4d75-9271-8b3b5e33df1c/scratchpad/tim/tim-review.test.tsx`. Sizes come from `bench/size/measure.ts --app`
(minified + gzip).

| #   | area                | sigil today                                                                                             | idiomatic Effect                                                                           | gain       | cost                                                                                        | verdict             | status                              |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------- |
| 1   | component failures  | `Effect.runSyncWith` throws; whole render dies (T2), page defect gives a blank page (T7)                | `runSyncExitWith` + an error boundary read from `Context`, rendered from the `Cause`       | high       | ~0                                                                                          | change              | fixed                               |
| 2   | services / DI       | `Context` frozen at mount + an owner-tree `provide`/`inject`; router found at runtime (T1)              | per-component `Context`, `provideService(view)`, `Router` as a `Context.Service`           | high       | one `Context.add` per provider; `inject` and its keys deleted                               | change              | fixed                               |
| 3   | router cache        | `Map` + `Clock` + `FiberMap` + sweep                                                                    | `Cache` (TTL = gcTime, in-flight sharing) + a timestamp for staleness                      | medium     | `Cache` alone is 12.0 kB gz, smaller than `FiberHandle` alone (13.1 kB): mostly shared core | change              | fixed                               |
| 4   | router edges        | plain `History` that leaks `popstate` (T5); `navigate: void`; work in `addObserver`; waiter array       | `History` and scroll as scoped Layers; `navigate` returns an Effect; `Latch` for `settled` | medium     | small                                                                                       | change              | fixed (scroll stays inline)         |
| 5   | lifetimes           | ambient global owner + a `Scope` per component; a `watch` made from a fiber outlives it (T3)            | `Scope` is the only component lifetime; the owner stays internal; a scoped `watch`         | medium     | none on the hot path                                                                        | change              | fixed                               |
| 6   | machines            | `effect-machine`; Tabs runs a callback inside a transition (T4)                                         | fix Tabs now; try a small machine on `SubscriptionRef` + `FiberHandle`                     | medium     | Dialog + effect-machine 51.7 kB gz vs a plain Effect statechart 30.1 kB                     | experiment          | Tabs fixed; machine experiment open |
| 7   | SSE retry           | 3 `Ref`s + hand-written backoff                                                                         | `Stream.retry`/`repeat` + `Schedule.exponential` + `Schedule.modifyDelay`                  | low/medium | reset semantics need a TestClock test                                                       | change              | open                                |
| 8   | router hygiene      | `type R = never` + casts, `JSON.stringify` keys and equality, `try/catch` JSON, `throw` in `Effect.gen` | `Data`/`Equal` keys, `Schema.UnknownFromJsonString`, `Effect.die`                          | low        | none                                                                                        | change when touched | open                                |
| 9   | global counters     | `routeIds`, history `keys`, element `instances` at module level                                         | a per-render counter in a `Context.Reference`                                              | low        | none                                                                                        | change              | open                                |
| 10  | signals in services | `Session`, `Market` expose sigil signals                                                                | keep for view-state services; `SubscriptionRef` for domain services                        | low        | a fiber per bridge                                                                          | keep                | kept                                |
| 11  | observability       | navigation spans; bodies untraced; page defects logged under `sigil.navigate`                           | optional `component("Name", body)` that uses `Effect.fn`                                   | low        | one span per named mount                                                                    | experiment          | experiment                          |

## 1. Component failures are not Causes

`render/scoped.ts:41` runs every body with `Effect.runSyncWith(context)(body)`. `component` types the body
as `Effect<V, never, R>` (`render/view.ts:305`), but defects and async still happen:

- T2: `h.main(Healthy(), Slow())`, where `Slow` does `yield* Effect.sleep(1)`. The whole `renderTree`
  fails with `Die(AsyncFiberError: An asynchronous Effect was executed with Effect.runSync)`. It doesn't
  name the component, and the healthy sibling is lost too.
- T7: a routed page whose body dies renders `""`. The root's `errorComponent` never runs. The defect
  escapes through the signal flush inside `commit` (`router/router.ts:445`), the navigation fiber catches
  it and logs `sigil navigation failed` (`router.ts:610`). The batch threw halfway through, so the match
  signals are left half-updated.

Idiomatic: run the body to an `Exit` and render it. An error boundary is a `Context.Reference` holding a
`(cause) => Child`, so a route's `errorComponent` sets it for its subtree (that needs finding 2):

```ts
export const ErrorBoundary = Context.Reference<
  (cause: Cause.Cause<unknown>) => Child
>("sigil/ErrorBoundary", {
  defaultValue: () => (cause) => `Error: ${Cause.pretty(cause)}`,
})

runBody: (body, build, context) => {
  const exit = Effect.runSyncExitWith(Context.add(context, Scope.Scope, child))(
    body,
  )
  return Exit.isSuccess(exit)
    ? build(exit.value)
    : build(Context.get(context, ErrorBoundary)(exit.cause))
}
```

Gain: one failure model for loaders and bodies (`Cause` in, view out). A broken widget stays a broken
widget. Cost: none, since `runSyncExitWith` is the same call without the throw. sigil still renders
synchronously.

## 2. One DI system, and let it be Context

What sigil does: `runtimeOf` captures one `context` at `makeRuntime` (`render/scoped.ts:55`) and every
nested component reuses it. Children are built after the parent's `runSync` returns, so whatever the
parent provided is gone. T1: `Parent` wraps its body in `Effect.provideService(Theme, …)` and renders
`Child`, which reads `Theme`. The types still require `Theme` at `renderTree`, and at runtime the child
fails. The types are honest, but the feature is missing.

To fill the gap, `signal/core.ts:365-398` adds a second, untyped DI: injection keys with `provide`/`inject`.
It carries `RuntimeKey`, `RouterKey` and `DepthKey`. So the router, the dependency nearly every page
uses, is the one dependency the compiler doesn't check. sigil's own test confirms it is a runtime throw
(`test/errors.test.tsx:157`, "useRouter needs a router"). `effect/ui`'s Router doc states the opposite
rule: "a missing Router is a compile error at `mount`".

Idiomatic: the component runtime carries a `Context`, and a view combinator extends it for a subtree:

```ts
export const provideService: <I, S>(
  tag: Context.Key<I, S>,
  service: S,
) => <T extends string, R>(view: View<T, R>) => View<T, Exclude<R, I>>

export class Router extends Context.Service<
  Router,
  {
    readonly location: Accessor<Location>
    readonly navigate: (
      href: string,
      options?: { readonly replace?: boolean },
    ) => Effect.Effect<void>
    // ...
  }
>()("sigil/router/Router") {}

// a page
const router = yield* Router
```

`RouterView` becomes `provideService(Router, router)(Outlet())`. Outlet depth becomes a `Context.Reference`
with default 0. `RuntimeKey` goes away, because the runtime is just "the current Context + Scope". Delete
the injection keys, `provide`/`inject` and `Owner.provided`. Gain: one way to inject, subtree services
(themes, forms, per-dialog options) and a typed router. Cost: a `Context.add` per provider, which copies a
small map and is cheap next to building DOM. `Link` gains `Router` in its `R`, and `RouterView` removes it.

## 3. The router cache is `Cache` plus a timestamp

`router.ts:254-407` builds its own cache: a `Map` of `{ data, updatedAt, preload }`, a manual `sweep`
on every navigation, and in-flight sharing through `FiberMap.getUnsafe` + `Fiber.join`. Effect's `Cache`
already shares in-flight lookups, has capacity and TTL from the `Clock`, and has `refresh`:

```ts
const cache =
  yield *
  Cache.make({
    capacity: 500,
    timeToLive: () => config.gcTime,
    lookup: ([route, id, args]: Key) =>
      Effect.map(loader(route, args), (data) => ({ data, at: now() })),
  })
const entry = yield* Cache.get(cache, key)
if (age(entry) >= staleTime)
  yield* Effect.forkIn(Cache.refresh(cache, key), scope) // stale-while-revalidate
```

The key should be a `Data.struct`, not a `JSON.stringify` string (`router.ts:298`). Gain: about 70
fewer lines, no sweep, and `Cache.invalidateAll` for `invalidate`. Cost: `Cache` alone builds to
12.0 kB gz, while `FiberHandle.makeRuntime` alone builds to 13.1 kB, so they share most of the code. I did
not measure the change inside `sigil-router`. `effect/ui`'s `Query` does everything TanStack does
(staleTime, idle TTL, tags, persistence), but it builds to 61.8 kB gz: only worth it if the app already
ships `effect/ui`.

## 4. Router edges: History, navigate, settled

- The browser history (`router/history.ts:75`) adds a `popstate` listener at call time. Its `dispose` is
  never called: `Router.make` only removes its own listener (`router.ts:672`). T5: after the app's Scope
  closes, 1 listener was added and 0 removed. Idiomatic: `History` is a `Context.Service` with
  `layerBrowser` (built with `Effect.acquireRelease`) and `layerMemory`, like `effect/ui`'s
  `Router.memory` / `BrowserRouter.layer`.
- `navigate`, `invalidate` and `back` return `void`, so Effect code calls them as side effects
  (`examples/notes/src/pages/AdminPage.tsx:15`, `NotesLayout.tsx:15`, `LoginPage.tsx:17`). They should
  return Effects. Event handlers can keep a sync form.
- After a navigation, the work (redirect push, scroll restore, `finish`) runs in a
  `fiber.addObserver` callback (`router.ts:617`), outside the fiber: it isn't traced and its errors
  aren't typed. Do it inside the fiber with `Effect.onExit`. Scroll should be a small service, so tests
  don't need `typeof window` checks.
- `settled` is a hand-made waiter array plus `Effect.callback` (`router.ts:260, 584, 716`). That is a
  `Latch`: close it in `start`, open it in `finish`, and `settled = latch.await`. Today, if the router's
  Scope closes during a navigation, `finish` never runs and every waiter hangs.

## 5. Owner tree vs Scope

Each Effect component gets both a sigil owner and a forked `Scope`, cross-linked with `onCleanup`
(`render/scoped.ts:30-44`). The owner is a module global (`currentOwner`, `signal/core.ts:30`) and doesn't
follow fibers. T3: a component forks a fiber that sleeps 5 ms and then calls `watch`. After the
component's Scope closes, the watch still runs on every write, because it was adopted by no owner. Anything
reactive created in `fromStream`, `action` or a forked fiber has the same problem.

Keep the owner tree for computations: rerun-disposal is the hot path, and the bench shows it pays off.
But make the `Scope` the only lifetime that users and Effect code see:

```ts
export const watchScoped = (
  fn: () => void,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.flatMap(
    Effect.sync(() => owner((dispose) => (watch(fn), dispose), undefined)),
    (dispose) => Effect.addFinalizer(() => Effect.sync(dispose)),
  )
```

`resource`, `fromStream` and `sse` already tie their fibers to the Scope. Only their `watch` calls rely on
the ambient owner (`signal/effect.ts:32`). Cost: none in rendering.

## 6. effect-machine and kit

Machines with Schema states and state-owned work are a good fit for Effect, and the dashboard's
connection machine is the best code in the repo. Two problems:

- T4: `Tabs`' `select` (`packages/kit/src/tabs.ts:46-52`) calls `onValueChange` inside a transition, so
  `simulate`, which is documented as "runs transitions only", fires user callbacks. `Dialog` does the same
  job correctly, with a `.background` stream of state changes (`dialog.ts:127`). Use one way: Dialog's.
- Cost: an app with Dialog on effect-machine builds to 51.7 kB gz. A plain Effect statechart (Schema
  tagged unions + `SubscriptionRef` + a `FiberHandle` that state-owned work runs in) builds to 30.1 kB.
  That rough sketch is in the scratch file. effect-machine is also a third-party package on the core path,
  with its own `ActorRef` and `simulate`. The kit only uses `on`, `spawn`, `background`, `task` and
  `timeout`, which is about 80 lines on Effect primitives. Experiment before deciding: kit behaviour may
  grow into what effect-machine already has.

Smaller: `DialogOptions`/`TabsOptions` are services that hold a `() => Input` thunk of mutable props, and
`OpenActor` exists only to pass `send` inward. Passing props as events (the "controlled prop sends an
event" rule) would remove both.

## 7. SSE reconnection belongs in a Schedule

`sse/sse.ts:61-138` keeps `lastId`, `delay` and `failures` in Refs and computes
`2 ** min(failed, 16)` by hand. Keep the Ref for `retry:` and `Last-Event-ID`, and let a Schedule do the
backoff:

```ts
const afterServerDelay = <A, I>(schedule: Schedule.Schedule<A, I>) =>
  schedule.pipe(
    Schedule.modifyDelay(({ duration }) =>
      Effect.map(Ref.get(serverDelay), (base) =>
        Duration.min(Duration.sum(base, duration), "30 seconds"),
      ),
    ),
  )

connection.pipe(
  Stream.retry(afterServerDelay(Schedule.exponential("1 second"))), // network error, non-2xx
  Stream.repeat(afterServerDelay(Schedule.spaced(0))), // server closed the stream
)
```

Gain: the standard tool, and less code. Cost: check that `Stream.retry` resets after a successful
connection (the current code resets on `execute`). The existing TestClock test in `sse.test.ts` covers it.

## 8. Router hygiene (do it when touching the file)

`type R = never` plus casts (`router.ts:235, 368, 425, 721`) erase the services the public type promises.
`parseSearchValue` uses `try { JSON.parse }` (`route.ts:270`): use `Schema.UnknownFromJsonString`.
`redirectOf` casts `as Redirect` (`router.ts:157`): match a `Schema.TaggedError`. `checkPages` throws inside
`Effect.gen` (`router.ts:192`): `return yield* Effect.die(...)`. Search equality by `JSON.stringify`: `Equal`.

## 9 to 11. Smaller points

- **Global counters**: `routeIds`, history `keys` and element `instances` are module state, so ids differ
  between server and client and change with test order. A per-render `Context.Reference` counter fixes it.
- **Signals in services** (`Session.user`, `Market.quotes`): fine for view state. A service a server or CLI
  also uses should expose `SubscriptionRef`, bridged with `fromStream`, at a fiber each.
- **Observability**: navigation spans are good. Bodies are now named in errors by their function's name; an
  optional span per named component (`Effect.fn`) is still an experiment.

## Fixed

Each fix came with a regression test that failed on the old code for the reason above and passes now.
Tests that needed the new API had their setup (not their assertion) moved to it.

| finding | regression test                                                                                                                                                 | what changed                                                                                                                                                                                                                                                                                                                                             |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | `failures.test.tsx`: "a component body that fails is logged by name and its siblings still render"; "a page whose body dies renders its route's errorComponent" | bodies run with `runSyncExitWith`; `ErrorBoundary` (a `Context.Reference`) renders the `Cause`; a route's `errorComponent` is its page's boundary; unhandled: logged as `sigil: component "Name" failed` (`render`), or an uncaught error after the render (`renderUnsafe`)                                                                              |
| 2       | `services.test.tsx`: "a view provides a service to its children"; `errors.test.tsx`: "a missing Router is a type error at render"                               | every owner carries its runtime (Context + Scope); `provideService(view, Tag, service)` removes `Tag` from `R`; `Router` is a `Context.Service` (`Router.layer`, `yield* Router`); the injection keys with `provide`/`inject`, the router hooks and the router provider removed. `Link`/`Outlet` stay service-free for JSX and check the Router at build |
| 3, 4    | `router.test.tsx`: "navigate is an Effect that starts the navigation"; "the browser history removes its popstate listener when the app closes"                  | loaders go through `Cache` (in-flight sharing, TTL = gcTime, stale-while-revalidate by timestamp); `settled` is a `Latch`; `History` is a service with `layerBrowser` (scoped listener) and `layerMemory`; `navigate`/`invalidate`/`back` are Effects; post-navigation work runs in the navigation fiber                                                 |
| 5       | `lifetime.test.ts`: "a watch created by a component's fiber stops with the component"                                                                           | a computation created in a component's fiber is owned by that component (found through `Fiber.getCurrent()`)                                                                                                                                                                                                                                             |
| Tabs    | `kit.test.tsx`: "simulating tabs runs no user callback"                                                                                                         | `onValueChange` reported from state changes, like Dialog                                                                                                                                                                                                                                                                                                 |

Moving post-navigation work into the fiber exposed a re-entrancy bug: a redirect that settles synchronously
started its next navigation inside `runNavigation`'s own call, which then interrupted it. The existing
"redirects from beforeLoad" test caught it; the fiber now yields before following a redirect. The
"closing the router Scope interrupts a preload's loader" test slept 10 ms and flaked under load; it now waits
for the loader to start.

Sizes (`bench/size/measure.ts`, min+gzip, before → after): router app 47.9 → 50.4 kB (`Cache`, `Latch`,
Layers), `sigil-router` 43.1 → 45.5 kB, counter 16.2 → 14.3 kB and todo 17.1 → 15.2 kB (`makeRuntime` is
now tree-shaken from service-free apps). Signal core: no change (A/B in one session, 13.4–13.9 ms old,
13.2–13.7 ms new).

## Where sigil is already right

- **The synchronous signal graph.** `bench/signals.ts`: 10k→10k→10k with 1k writes takes 11.9 ms in sigil
  against 48.9 ms for `Atom` + `AtomRegistry`. On a diamond, sigil's `d` ran 1001 times with 0 glitches.
  Atom without `Atom.batch` ran it 2001 times with 1000 glitches. Atom is the wrong tool for DOM bindings.
  A custom graph next to Effect is justified.
- **Synchronous Effect bodies.** T6: 2000 components take 2.5 ms with plain bodies and 4.5 ms with Effect
  bodies, about 1 µs each for a fiber and a forked Scope. That is cheap for typed services and scoped
  work. Keep runSync, and make it runSyncExit (finding 1).
- **`View<Tag, R>`.** It follows the same rule as `effect/ui`: a missing service fails at the place that
  runs the app. Finding 2 finishes it: today the router and `ServiceFreeChild` (JSX children, fallbacks,
  islands) leave holes.
- **`resource`/`action`.** They are `FiberHandle.makeRuntime` + `AsyncResult`: latest wins, the old fiber
  is interrupted, and closing the Scope waits for it (`test/lifetime.test.ts`).
- **Edges and tests.** `render` is a scoped Effect, apps are `Layer.launch` at the edge
  (`examples/notes/src/main.tsx`), and `Notes` is a textbook `Context.Service` with `Effect.fn`
  and `Schema.TaggedError`. Loaders are Effects with `TestClock`. Params and search go through Schema.
  The terminal renderer uses `acquireRelease` and a sliding `Queue`. SSE uses `HttpClient` + `Sse` +
  Schema with a typed `SchemaError`.

## If I wrote it

Mostly what sigil is now: the synchronous signal core with owners kept internal; components run with
`runSyncExitWith` in their own `Scope` and `Context`; `provideService` and `ErrorBoundary` for subtrees;
`Router` and `History` as services wired in `main.ts` with `Layer.launch`; loaders through `Cache`. What is
left: the global counters (9), SSE on a Schedule (7), router hygiene (8), and the 80-line machine experiment
on `SubscriptionRef` + `FiberHandle` (6), which would save about 21 kB gz if it holds up.
