import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { start } from "sigil/dom"
import { ServerFn } from "sigil/fn"
import { History, Router } from "sigil/router"
import { pages, rootRoute } from "./pages.ts"

/** Hydrates the page the server rendered; the list is saved through the server functions. */
const App = Layer.effectDiscard(start(document.getElementById("app")!)).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, ServerFn.layerClient]),
  Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
