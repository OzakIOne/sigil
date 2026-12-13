import { Effect, Layer } from "effect"
import {
  FetchHttpClient,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http"

/**
 * A server's routes in this process, as the `fetch` of the app's
 * `FetchHttpClient`: the app's port and the server's `Port.serve` talk over
 * real HTTP messages, run with the test's services, so the TestClock paces
 * both sides.
 */
export const inProcess = (
  routes: Layer.Layer<never, never, HttpRouter.HttpRouter>,
) =>
  Layer.effect(
    FetchHttpClient.Fetch,
    Effect.gen(function* () {
      const handle = yield* HttpRouter.toHttpEffect(routes)
      const context = yield* Effect.context<never>()
      const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(
          input instanceof Request ? input : new URL(input, location.href),
          init,
        )
        return Effect.runPromiseWith(context)(
          handle.pipe(
            Effect.provideService(
              HttpServerRequest.HttpServerRequest,
              HttpServerRequest.fromWeb(request),
            ),
            Effect.map((response) =>
              HttpServerResponse.toWeb(response, {
                context,
                signal: request.signal,
              }),
            ),
            Effect.scoped,
          ),
        )
      }
      return fetch as typeof globalThis.fetch
    }),
  )
