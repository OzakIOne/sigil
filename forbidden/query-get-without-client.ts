// A loader returns `query.get`, and no `QueryClient` is given to `Router.layer` (SIGIL_MISSING_SERVICE).
import { Effect, Layer, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { h } from "sigil/dom"
import { Query } from "sigil/query"
import { History, Route, Router } from "sigil/router"
import { rootRoute } from "./notes.ts"

const titles = Query.make({
  name: "titles",
  arg: Schema.Number,
  lookup: (id: number) => Effect.succeed(`Note ${id}`),
})

const titleRoute = Route.make(rootRoute, {
  path: "title",
  loader: () => titles.get(1),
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
