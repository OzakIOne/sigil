// A route's notFoundComponent reads a service that nothing provides to `Router.layer` (SIGIL_MISSING_SERVICE).
import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { h } from "sigil/dom"
import { component } from "sigil/render"
import { History, Route, Router } from "sigil/router"
import { Notes } from "./notes.ts"

const Missing = component(() =>
  Effect.gen(function* () {
    yield* Notes
    return h.p("No such page.")
  }),
)
const root = Route.root({ notFoundComponent: Missing })
const homeRoute = Route.make(root, { path: "/" })

const router = Router.layer({
  root,
  pages: [Route.page(homeRoute, () => h.p("home"))],
})

export const main = () =>
  Effect.runFork(
    Layer.launch(router).pipe(
      Effect.provide([History.layerMemory("/nowhere"), Reactivity.layer]),
    ),
  )
