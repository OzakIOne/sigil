import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import { Notes } from "./Notes.ts"
import { pages, rootRoute } from "./routes.tsx"
import { Session } from "./Session.ts"

/**
 * The only wiring: the app's services are one Layer. Loaders, beforeLoad,
 * actions and machine effects all run with these services, and closing the
 * Layer's scope disposes the UI and interrupts every fiber it started.
 */
const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Notes.layer, Session.layer]),
  // One Reactivity for the router and Notes: a write reloads the loaders that read its keys.
  Layer.provide(Reactivity.layer),
)

Layer.launch(App).pipe(Effect.runFork)
