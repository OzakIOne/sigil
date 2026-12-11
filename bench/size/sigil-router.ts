import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { h, render } from "sigil/dom"
import { History, Outlet, Route, Router, RouterView } from "sigil/router"

const root = Route.root()
const home = Route.make(root, { path: "/" })
Layer.effectDiscard(render(RouterView(), document.body)).pipe(
  Layer.provide(
    Router.layer({
      root,
      pages: [
        Route.page(root, () => h.div(Outlet())),
        Route.page(home, () => h.p("home")),
      ],
    }),
  ),
  Layer.provide([History.layerBrowser, Reactivity.layer]),
  Layer.launch,
  Effect.runFork,
)
