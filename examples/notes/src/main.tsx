import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { Port } from "sigil/port"
import { Replay } from "sigil/replay"
import { History, Router, RouterView } from "sigil/router"
import { WebMcp } from "sigil/webmcp"
import { acrossTabs, chat } from "./Chat.ts"
import { Notes } from "./Notes.ts"
import { pages, rootRoute } from "./routes.tsx"
import { Session } from "./Session.ts"

/** The app's ports; the page around the app holds their JS side. */
const ports = Port.app(chat)
// The chat goes between this app's tabs.
acrossTabs(
  ports.ports.chat,
  new BroadcastChannel("sigil-notes-chat"),
  "a new tab",
)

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
  // The chat port, recorded in the session like the machines.
  Layer.provide(ports.layer),
  // The session's event log, and time travel in it (the bar under each page).
  Layer.provide(Replay.layer),
  Layer.provide(EventLog.layer()),
  // One Reactivity for the router and Notes: a write reloads the loaders that read its keys.
  Layer.provide(Reactivity.layer),
  // Every mounted machine's events and the router's pages become WebMCP tools for in-browser agents.
  Layer.provide(WebMcp.layer),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
