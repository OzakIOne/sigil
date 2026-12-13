/**
 * The page bench/cancel.ts drives in Chrome: each piece of async work asks
 * `GET <api>/slow/<name>` with Effect's fetch `HttpClient`, and a button takes
 * away what started it: a component reading a query, a component with a
 * `resource`, a component whose machine runs a task, and a route branch whose
 * loaders read a query and the API (left by navigating home).
 */
import { Context, Effect, FiberSet, Layer, Schema } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { component, h, provideService, render, Show } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"
import { Query, QueryClient } from "sigil/query"
import { History, Outlet, Route, Router, RouterView } from "sigil/router"
import { resource } from "sigil/signal"

const api = new URLSearchParams(location.search).get("api") ?? ""

const getText = (name: string) =>
  HttpClient.get(`${api}/slow/${name}`).pipe(
    Effect.flatMap((response) => response.text),
    Effect.orDie,
  )

const slowQuery = Query.make({
  name: "slow",
  arg: Schema.String,
  lookup: getText,
})

const QueryReader = component(() =>
  Effect.map(
    slowQuery.use(() => "query"),
    (result) => h.p(() => `query: ${result()._tag}`),
  ),
)

const ResourceReader = component(() =>
  Effect.map(
    resource(() => "resource", getText),
    (result) => h.p(() => `resource: ${result()._tag}`),
  ),
)

const save = valueMachine({
  name: "save",
  schema: Schema.String,
  initial: "task",
  task: { success: Schema.String, run: ({ value }) => getText(value) },
})

const Saver = component(() =>
  Effect.gen(function* () {
    const saving = yield* useMachine(save)
    saving.run()
    return h.p(() => `task: ${saving.running() ? "running" : "idle"}`)
  }),
)

const rootRoute = Route.root()
const homeRoute = Route.make(rootRoute, { path: "home" })
const layoutRoute = Route.make(rootRoute, {
  path: "a",
  loader: () => slowQuery.get("loader-query"),
})
const leafRoute = Route.make(layoutRoute, {
  path: "b",
  loader: () => getText("loader"),
})

const parts = ["query", "resource", "task"] as const
const shown = valueMachine({
  name: "shown",
  schema: Schema.Struct({
    query: Schema.Boolean,
    resource: Schema.Boolean,
    task: Schema.Boolean,
  }),
  initial: { query: true, resource: true, task: true },
  events: { Hide: { part: Schema.Literals(parts) } },
  on: { Hide: (value, { part }) => ({ ...value, [part]: false }) },
})

const App = component(() =>
  Effect.gen(function* () {
    const visible = yield* useMachine(shown)
    // A navigation is the router's work, not app state: run it with a runner this component owns.
    const run = yield* FiberSet.makeRuntime<never, void, never>()
    const router = yield* Layer.build(
      Router.layer({
        root: rootRoute,
        pages: [
          Route.page(rootRoute, () => h.div(Outlet())),
          Route.page(homeRoute, () => h.p({ id: "home" }, "home")),
          Route.page(layoutRoute, () => h.div(Outlet())),
          Route.page(leafRoute, (match) => h.p(() => match.data())),
        ],
      }),
    ).pipe(Effect.map(Context.get(Router)))
    return h.main(
      ...parts.map((part) =>
        h.button(
          { id: `hide-${part}`, onClick: () => visible.send.Hide({ part }) },
          `hide ${part}`,
        ),
      ),
      h.button(
        { id: "go-home", onClick: () => void run(router.navigate(homeRoute)) },
        "home",
      ),
      Show({
        when: () => visible.value().query,
        children: () => QueryReader(),
      }),
      Show({
        when: () => visible.value().resource,
        children: () => ResourceReader(),
      }),
      Show({ when: () => visible.value().task, children: () => Saver() }),
      provideService(RouterView(), Router, router),
    )
  }),
)

Layer.launch(
  Layer.effectDiscard(render(App(), document.getElementById("app")!)).pipe(
    Layer.provide(
      Layer.mergeAll(
        FetchHttpClient.layer,
        History.layerMemory("/a/b"),
        QueryClient.layer.pipe(Layer.provideMerge(Reactivity.layer)),
      ),
    ),
  ),
).pipe(Effect.runFork)
