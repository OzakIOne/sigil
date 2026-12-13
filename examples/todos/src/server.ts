/// <reference types="@sigil/vite/template" />
import { Layer } from "effect"
import { HttpRouter } from "effect/http"
import { renderDocument } from "sigil/server"
import template from "virtual:sigil/template"
import { backend } from "./backend.ts"
import { pages, rootRoute } from "./pages.ts"

/** The server entry (`sigil({ server: "./src/server.ts" })`): pages and the server functions. */
export default HttpRouter.add("GET", "/*", (request) =>
  renderDocument(request.url, { root: rootRoute, pages, template }),
).pipe(Layer.provideMerge(backend))
