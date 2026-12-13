import { BrowserRuntime } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { start } from "sigil/dom"
import { ServerFn } from "sigil/fn"
import { follow } from "sigil/live"
import { History, Router } from "sigil/router"
import "./app.css"
import { app } from "./pages.ts"

/**
 * The browser: `start` hydrates the page the server rendered (no loader runs
 * again). Writes are server functions; `/live` tells this page about other
 * pages' writes, from the moment the server rendered it.
 */
const App = Layer.effectDiscard(
  Effect.andThen(
    start(document.getElementById("app")!),
    Effect.forkScoped(Effect.ignore(follow("/live"))),
  ),
).pipe(
  Layer.provide(Router.layer(app)),
  Layer.provide(ServerFn.layerClient),
  Layer.provide([
    History.layerBrowser,
    Reactivity.layer,
    FetchHttpClient.layer,
  ]),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
