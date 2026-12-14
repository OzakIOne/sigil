import { BrowserRuntime } from "@effect/platform-browser"
import { DevtoolsPanel } from "@sigil/devtools"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { start } from "sigil/dom"
import { ServerFn } from "sigil/fn"
import { EventLog } from "sigil/log"
import { Port } from "sigil/port"
import { Replay } from "sigil/replay"
import { History, Router } from "sigil/router"
import { WebMcp } from "sigil/webmcp"
import { acrossTabs, chat } from "./Chat.ts"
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
 * `start` hydrates the page the server rendered (`server.ts`).
 */
const App = Layer.effectDiscard(start(document.getElementById("app")!)).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Session.layer]),
  // The server functions (`api.ts`) are calls to the server.
  Layer.provide(ServerFn.layerClient),
  Layer.provide(FetchHttpClient.layer),
  // The chat port, recorded in the session like the machines.
  Layer.provide(ports.layer),
  // In `vite dev`, the devtools panel (bottom right): actors, event log, router, diagnostics, timeline.
  Layer.provide(DevtoolsPanel.layer),
  // The session's event log, and time travel in it (the bar under each page).
  Layer.provide(Replay.layer),
  Layer.provide(EventLog.layer()),
  // One Reactivity for the router and the server functions: a write reloads the loaders that read its keys.
  Layer.provide(Reactivity.layer),
  // Every mounted machine's events and the router's pages become WebMCP tools for in-browser agents.
  Layer.provide(WebMcp.layer),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
