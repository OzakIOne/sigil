/// <reference types="@sigil/vite/template" />
import { Layer } from "effect"
import { HttpRouter } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { renderDocument } from "sigil/server"
import template from "virtual:sigil/template"
import { Api } from "./Api.ts"
import { Auth } from "./Auth.ts"
import { pages } from "./pages.tsx"
import { rootRoute } from "./routes.tsx"

/**
 * The server entry (`sigil({ server: "./src/server.ts" })`): every page
 * request is the app rendered at its URL. `renderDocument` streams it: an
 * invoice's page goes out with its activity loading, and the activity
 * follows when the Api answers. The browser hydrates it (`main.tsx`).
 */
export default HttpRouter.add("GET", "/*", (request) =>
  renderDocument(request.url, { root: rootRoute, pages, template }),
).pipe(
  Layer.provideMerge(Layer.mergeAll(Api.layer, Auth.layer)),
  Layer.provideMerge(Reactivity.layer),
)
