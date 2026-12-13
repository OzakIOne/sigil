import { NodeHttpServer } from "@effect/platform-node"
import { Effect, Schedule, Scope, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { Port } from "sigil/port"
import type { Connect, Plugin } from "vite"
import { quoteFeed, randomUpdate } from "./Market.ts"

/** One random walk, an update every `everyMs`: what one app that connects gets. */
export const randomQuotes =
  (everyMs = 150) =>
  () => {
    const prices = new Map<string, number>()
    return Stream.fromEffectSchedule(
      randomUpdate(prices),
      Schedule.spaced(everyMs),
    )
  }

/**
 * `/api/quotes`: the quote port's server side, a server-sent event stream of
 * price updates encoded with the port's Schema, `quotes()` for each
 * connection.
 */
export const quoteRoutes = (quotes = randomQuotes()) =>
  Port.serve(quoteFeed, { path: "/api/quotes", events: () => quotes() })

/** The routes as a Connect middleware, for the Vite dev and preview servers; a request they do not serve goes on. */
const middleware = Effect.gen(function* () {
  const scope = yield* Scope.make()
  const app = yield* HttpRouter.toHttpEffect(quoteRoutes()).pipe(
    Scope.provide(scope),
  )
  const handler = yield* NodeHttpServer.makeHandler(app, { scope })
  const use: Connect.NextHandleFunction = (request, response, next) =>
    request.url?.startsWith("/api/quotes") ? handler(request, response) : next()
  return use
})

/** Serves `/api/quotes` from a Connect server: the Effect handler is made once, on the first request. */
const serveQuotes = (server: { readonly middlewares: Connect.Server }) => {
  let handle: Promise<Connect.NextHandleFunction> | undefined
  server.middlewares.use((request, response, next) => {
    handle ??= Effect.runPromise(middleware)
    void handle.then((use) => use(request, response, next))
  })
}

export const quotesServer = (): Plugin => ({
  name: "sigil-dashboard-quotes",
  configureServer: serveQuotes,
  configurePreviewServer: serveQuotes,
})
