import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { History, Router } from "sigil/router"
import { mount, routerLayer } from "./client.ts"
import { HackerNews } from "./Hn.ts"

/**
 * The browser: hydrate the server's page (or render, without one), then
 * every navigation is a SPA navigation that fetches JSON from the HN API.
 * Closing the Layer's scope disposes the UI and interrupts its fibers.
 */
const state = Router.readState()

const App = mount(document.getElementById("app")!, state).pipe(
  Layer.provide(routerLayer(state)),
  Layer.provide([History.layerBrowser, HackerNews.layer]),
  Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
