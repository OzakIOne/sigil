/// <reference types="@sigil/vite/template" />
import { Layer } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { renderDocument } from "sigil/server"
import template from "virtual:sigil/template"
import { pages } from "./app.tsx"
import { HackerNews } from "./Hn.ts"
import { rootRoute } from "./routes.tsx"

/**
 * The server entry (`sigil({ server: "./src/server.ts" })`): every page
 * request is the app rendered at its URL with its loaders' data, on the live
 * HN API. The browser hydrates it (`main.tsx`).
 */
export default HttpRouter.add("GET", "/*", (request) =>
  renderDocument(request.url, { root: rootRoute, pages, template }),
).pipe(
  Layer.provideMerge(HackerNews.layer),
  Layer.provideMerge(Layer.mergeAll(FetchHttpClient.layer, Reactivity.layer)),
)
