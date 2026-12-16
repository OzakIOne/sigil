import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { start } from "sigil/dom"
import { ServerFn } from "sigil/fn"
import { History, Router } from "sigil/router"
import { pages, rootRoute } from "./app.ts"

const App = Layer.effectDiscard(start(document.getElementById("app")!)).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, ServerFn.layerClient]),
  Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
)

Effect.runFork(Layer.launch(App))
