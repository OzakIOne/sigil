import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { Replay } from "sigil/replay"
import { History, Router, RouterView } from "sigil/router"
import { WebMcp } from "sigil/webmcp"
import { Notes } from "./Notes.ts"
import { pages, rootRoute } from "./routes.tsx"
import { Session } from "./Session.ts"

/**
 * The only wiring: the app's services are one Layer. Loaders, beforeLoad
 * and machine tasks all run with these services, and closing the
 * Layer's scope disposes the UI and interrupts every fiber it started.
 */
const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Notes.layer, Session.layer]),
  // The session's event log, and time travel in it (the bar under each page).
  Layer.provide(Replay.layer),
  Layer.provide(EventLog.layer()),
  // One Reactivity for the router and Notes: a write reloads the loaders that read its keys.
  Layer.provide(Reactivity.layer),
  // Every mounted machine's events and the router's pages become WebMCP tools for in-browser agents.
  Layer.provide(WebMcp.layer),
)

Layer.launch(App).pipe(Effect.runFork)
