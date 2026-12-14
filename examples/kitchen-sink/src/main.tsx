import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { start } from "sigil/dom"
import { History, Router } from "sigil/router"
import { Api } from "./Api.ts"
import { Auth } from "./Auth.ts"
import { pages } from "./pages.tsx"
import { rootRoute } from "./routes.tsx"

/**
 * The only wiring: one Layer. `start` hydrates the page the server streamed
 * (`server.ts`); closing the Layer disposes the UI and interrupts every fiber
 * it started.
 */
const App = Layer.effectDiscard(start(document.getElementById("app")!)).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Api.layer, Auth.layer]),
  // One Reactivity: an Api write reloads the loaders that read its keys.
  Layer.provide(Reactivity.layer),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
