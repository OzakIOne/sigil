/**
 * The two-route app in sigil: `/` and `/items/:id?tab=…` (typed number param,
 * a search param with a default), a loader that waits `bench.loaderDelay` ms,
 * and the item page in its own chunk. Same app in router.effectui.ts,
 * router.react.ts and router.solid.tsx. `bench.loads` counts data fetches.
 */
import { Effect, Layer, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { h, render } from "sigil/dom"
import { History, Link, Outlet, Route, Router, RouterView } from "sigil/router"

const bench = globalThis as { loads?: number; loaderDelay?: number }

export const rootRoute = Route.root({
  pendingComponent: () => h.p({ id: "pending" }, "Loading…"),
})

const layout = () =>
  h.div(
    h.nav(
      Link({ to: homeRoute, children: "Home" }),
      Link({
        to: itemRoute,
        params: { id: 42 },
        search: { tab: "details" },
        children: "Item 42",
      }),
    ),
    h.main(Outlet()),
  )

export const homeRoute = Route.make(rootRoute, { path: "/" })

export const itemRoute = Route.make(rootRoute, {
  path: "items/:id",
  params: { id: Schema.FiniteFromString },
  search: {
    tab: Schema.String.pipe(
      Schema.withDecodingDefaultKey(Effect.succeed("info")),
    ),
  },
  loader: ({ params }) =>
    Effect.suspend(() => {
      bench.loads = (bench.loads ?? 0) + 1
      return Effect.sleep(bench.loaderDelay ?? 0)
    }).pipe(Effect.as({ title: `Item ${params.id}` })),
})

Layer.effectDiscard(render(RouterView(), document.getElementById("app")!)).pipe(
  Layer.provide(
    Router.layer({
      root: rootRoute,
      pages: [
        Route.page(rootRoute, layout),
        Route.page(homeRoute, () => h.h1("Home")),
        Route.page(
          itemRoute,
          Route.lazy(() => import("./item.sigil.ts")),
        ),
      ],
    }),
  ),
  Layer.provide([History.layerBrowser, Reactivity.layer]),
  Layer.launch,
  Effect.runFork,
)
