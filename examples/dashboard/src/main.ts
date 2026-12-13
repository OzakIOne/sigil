import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { render } from "sigil/dom"
import { Port } from "sigil/port"
import { App } from "./App.ts"
import { Market, quoteFeed } from "./Market.ts"

Layer.launch(
  Layer.effectDiscard(render(App(), document.getElementById("app")!)).pipe(
    Layer.provide(Market.layer),
    // The quote port reads the server's `/api/quotes` events.
    Layer.provide(
      Port.layerEventSource(quoteFeed, "/api/quotes").pipe(
        Layer.provide(FetchHttpClient.layer),
      ),
    ),
  ),
).pipe(BrowserRuntime.runMain)
