// `Router.layer` needs a `Reactivity` service; only a History is given (SIGIL_MISSING_SERVICE).
import { Effect, Layer } from "effect"
import { h } from "sigil/dom"
import { History, Route, Router } from "sigil/router"
import { homeRoute, rootRoute } from "./notes.ts"

const router = Router.layer({
  root: rootRoute,
  pages: [Route.page(homeRoute, () => h.h1("Home"))],
})

export const main = () =>
  Effect.runFork(
    Layer.launch(router).pipe(Effect.provide(History.layerMemory("/"))),
  )
