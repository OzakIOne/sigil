// The glue between Vite's Node dev server and the app's fetch-style handler.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics nodeBuiltinImport:skip-file
import { readFile } from "node:fs/promises"
import type { IncomingMessage } from "node:http"
import { Readable } from "node:stream"
import { sigil } from "@sigil/vite"
import { defineConfig, type Plugin } from "vite"

/** The request Vite got, as a fetch `Request`. */
const toRequest = async (req: IncomingMessage, signal: AbortSignal) => {
  const chunks: Array<Buffer> = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers))
    if (typeof value === "string") headers.set(name, value)
  return new Request(`http://${req.headers.host}${req.url}`, {
    method: req.method ?? "GET",
    headers,
    signal,
    ...(chunks.length === 0 ? {} : { body: Buffer.concat(chunks) }),
  })
}

/**
 * Serves the app's server (`src/server/dev.ts`) inside Vite's dev server:
 * the API, the live channel and every page request. sigil ships no server
 * adapter, so this is the glue SolidStart's `vite dev` gives for free.
 */
const server = (): Plugin => ({
  name: "todomvc-server",
  configureServer(vite) {
    vite.middlewares.use((req, res, next) => {
      const url = req.url ?? "/"
      const isPage =
        req.method === "GET" && (req.headers.accept ?? "").includes("text/html")
      if (!url.startsWith("/api/") && url !== "/live" && !isPage) return next()
      const abort = new AbortController()
      res.on("close", () => abort.abort())
      void (async () => {
        const { handle } = (await vite.ssrLoadModule(
          "/src/server/dev.ts",
        )) as typeof import("./src/server/dev.ts")
        const template = await vite.transformIndexHtml(
          url,
          await readFile("index.html", "utf8"),
        )
        const response = await handle(
          await toRequest(req, abort.signal),
          template,
        )
        res.statusCode = response.status
        response.headers.forEach((value, name) => res.setHeader(name, value))
        if (response.body === null) res.end()
        else
          Readable.fromWeb(
            response.body as Parameters<typeof Readable.fromWeb>[0],
          ).pipe(res)
      })().catch(next)
    })
  },
})

export default defineConfig({ plugins: [sigil(), server()] })
