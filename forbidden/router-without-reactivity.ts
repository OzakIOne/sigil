// `Router.make` needs a `Reactivity` service; only a History is given (SIGIL_MISSING_SERVICE).
import { Effect } from "effect"
import { h } from "sigil/dom"
import { History, Route, Router } from "sigil/router"
import { homeRoute, rootRoute } from "./notes.ts"

const router = Router.make({
  root: rootRoute,
  pages: [Route.page(homeRoute, () => h.h1("Home"))],
})

export const main = () =>
  Effect.runFork(
    router.pipe(Effect.scoped, Effect.provide(History.layerMemory("/"))),
  )
