import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { start } from "sigil/dom"
import { History, Router } from "sigil/router"
import { pages } from "./app.tsx"
import { HackerNews } from "./Hn.ts"
import { rootRoute } from "./routes.tsx"

/**
 * The browser: `start` hydrates the server's page (no request at boot), then
 * every navigation is a SPA navigation that fetches JSON from the HN API.
 * Closing the Layer's scope disposes the UI and interrupts its fibers.
 */
const App = Layer.effectDiscard(start(document.getElementById("app")!)).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, HackerNews.layer]),
  Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
