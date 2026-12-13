// A loader reads a service that nothing provides to `Router.layer` (SIGIL_MISSING_SERVICE).
import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { h } from "sigil/dom"
import { History, Route, Router } from "sigil/router"
import { Notes, rootRoute } from "./notes.ts"

const titleRoute = Route.make(rootRoute, {
  path: "title",
  loader: () => Notes.use((notes) => notes.title(1)),
})

const router = Router.layer({
  root: rootRoute,
  pages: [Route.page(titleRoute, (match) => h.h1(match.data))],
})

export const main = () =>
  Effect.runFork(
    Layer.launch(router).pipe(
      Effect.provide([History.layerMemory("/title"), Reactivity.layer]),
    ),
  )
