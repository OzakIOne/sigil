/// <reference types="@sigil/vite/template" />
import { NodeServices } from "@effect/platform-node"
import { Layer } from "effect"
import { HttpRouter } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { Live, renderDocument } from "sigil/server"
import template from "virtual:sigil/template"
import { app } from "./pages.ts"
import { backend } from "./server/backend.ts"

/**
 * The server entry (`sigil({ server: "./src/server.ts" })`): every page
 * request is the page rendered at its URL, `/live` tells pages about other
 * pages' writes, and `backend` serves the server functions. The list is kept
 * in files under `.data/`.
 */
const pages = HttpRouter.add("GET", "/*", (request) =>
  renderDocument(request.url, { ...app, template }),
)

export default Layer.mergeAll(pages, Live.route("/live")).pipe(
  Layer.provideMerge(
    backend(
      KeyValueStore.layerFileSystem(".data").pipe(
        Layer.provide(NodeServices.layer),
        Layer.orDie,
      ),
    ),
  ),
)
