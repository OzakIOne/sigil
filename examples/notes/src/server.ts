/// <reference types="@sigil/vite/template" />
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { EventLog } from "sigil/log"
import { Port } from "sigil/port"
import { Replay } from "sigil/replay"
import { renderDocument } from "sigil/server"
import template from "virtual:sigil/template"
import { backend } from "./backend.ts"
import { chat } from "./Chat.ts"
import { pages, rootRoute } from "./routes.tsx"
import { Session } from "./Session.ts"

/**
 * The server entry (`sigil({ server: "./src/server.ts" })`): every page
 * request is the app rendered at its URL, and `backend` serves the server
 * functions. The page's services are the browser's, on the server.
 */
const Pages = HttpRouter.add("GET", "/*", (request) =>
  renderDocument(request.url, { root: rootRoute, pages, template }).pipe(
    // Each page has its own event log, as each browser tab does.
    Effect.provide(
      Layer.fresh(Replay.layer).pipe(Layer.provideMerge(EventLog.layer())),
    ),
  ),
)

// Merged, so the page requests are rendered with them.
export default Pages.pipe(
  Layer.provideMerge(backend),
  Layer.provideMerge(Layer.mergeAll(Session.layer, Port.app(chat).layer)),
  Layer.provideMerge(Replay.layer),
  Layer.provideMerge(EventLog.layer()),
)
