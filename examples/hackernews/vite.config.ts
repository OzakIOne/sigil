import { sigil } from "@sigil/vite"
import { defineConfig, type Plugin } from "vite"
import { css } from "./src/design.ts"

/**
 * Server rendering in the dev server: every page request (a GET that accepts
 * HTML) is rendered by `src/server.ts` through Vite's SSR module loader, so the
 * server runs the same route tree and pages as the browser, which hydrates.
 * `appType: "custom"` turns off Vite's own index.html fallback.
 */
const serverRender = (): Plugin => ({
  name: "hackernews-ssr",
  configureServer: (server) => () => {
    server.middlewares.use((request, response, next) => {
      const url = request.originalUrl ?? request.url ?? "/"
      if (
        request.method !== "GET" ||
        !(request.headers.accept ?? "").includes("text/html")
      )
        return next()
      server
        .ssrLoadModule("/src/server.ts")
        .then((module) => {
          const { handle, template } =
            module as typeof import("./src/server.ts")
          return server
            .transformIndexHtml(url, template)
            .then((html) => handle(url, html))
        })
        .then((page) => {
          if (page.location !== undefined) {
            response.writeHead(page.status, { location: page.location })
            response.end()
            return
          }
          response.writeHead(page.status, { "content-type": "text/html" })
          response.end(page.html)
        })
        .catch((error: unknown) => {
          if (error instanceof Error) server.ssrFixStacktrace(error)
          next(error)
        })
    })
  },
})

export default defineConfig({
  appType: "custom",
  plugins: [sigil({ style: css }), serverRender()],
})
