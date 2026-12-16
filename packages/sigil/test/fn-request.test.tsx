import { it } from "@effect/vitest"
import { Effect, Layer, Option, Schema } from "effect"
import {
  FetchHttpClient,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { h } from "sigil/dom"
import { ServerFn } from "sigil/fn"
import { Route } from "sigil/router"
import { Live, renderDocument, renderPage, serverFns } from "sigil/server"

/**
 * A server function's handler reads the request it serves
 * (`HttpServerRequest`: its cookies and headers), whether a loader calls it
 * during a server render or the browser calls it over RPC or with a form.
 */

const whoAmI = ServerFn.make("whoAmI", {
  payload: {},
  success: Schema.String,
})

/** The user the request's cookie names, as a cookie-based session would. */
const user = Effect.gen(function* () {
  const request = yield* Effect.serviceOption(
    HttpServerRequest.HttpServerRequest,
  )
  return Option.match(request, {
    onNone: () => "no request",
    onSome: (request) => request.cookies["user"] ?? "anonymous",
  })
})

const seen: Array<string> = []
const implementations = [
  whoAmI.implement(() =>
    Effect.tap(user, (name) => Effect.sync(() => seen.push(name))),
  ),
] as const

const rootRoute = Route.root()
const meRoute = Route.make(rootRoute, {
  path: "me",
  loader: () => whoAmI({}),
  schema: Schema.String,
})
const pages = [Route.page(meRoute, (me) => h.p(() => `user: ${me.data()}`))]
const options = { root: rootRoute, pages }
const template = `<html><head></head><body><div id="app"><!--app--></div></body></html>`

const routes = Layer.mergeAll(
  HttpRouter.add(
    "GET",
    "/page/me",
    renderPage("/me", options).pipe(
      Effect.map((page) => HttpServerResponse.text(page.html)),
    ),
  ),
  HttpRouter.add("GET", "/me", renderDocument("/me", { ...options, template })),
)

const makeServer = Effect.gen(function* () {
  const web = HttpRouter.toWebHandler(
    routes.pipe(
      Layer.provideMerge(serverFns(implementations, options)),
      Layer.provideMerge(Live.layer()),
    ),
    { disableLogger: true },
  )
  yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()))
  return (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request) return web.handler(input)
    // Set one by one: happy-dom's `Request` drops `cookie` and `referer` from `init`.
    const { headers, ...rest } = init ?? {}
    const request = new Request(
      new URL(String(input), "http://app.local"),
      rest,
    )
    for (const [name, value] of new Headers(headers))
      request.headers.set(name, value)
    return web.handler(request)
  }
})

const asAda = { headers: { cookie: "user=ada" } }

it.effect("a loader's server function reads the page request's cookie", () =>
  Effect.gen(function* () {
    const fetch = yield* makeServer
    const page = yield* Effect.promise(() =>
      fetch("/page/me", asAda).then((r) => r.text()),
    )
    expect(page).toContain("user: ada")
    const document = yield* Effect.promise(() =>
      fetch("/me", asAda).then((r) => r.text()),
    )
    expect(document).toContain("user: ada")
  }).pipe(Effect.scoped),
)

it.effect("called over RPC, the handler reads the call's request", () =>
  Effect.gen(function* () {
    const fetch = yield* makeServer
    const name = yield* whoAmI({}).pipe(
      Effect.provide(
        ServerFn.layerClient.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              Reactivity.layer,
              FetchHttpClient.layer,
              Layer.succeed(FetchHttpClient.Fetch, ((
                input: RequestInfo | URL,
                init?: RequestInit,
              ) => {
                const request = new Request(
                  new URL(String(input), "http://app.local"),
                  init,
                )
                request.headers.set("cookie", "user=grace")
                return fetch(request)
              }) as typeof globalThis.fetch),
            ),
          ),
        ),
      ),
    )
    expect(name).toBe("grace")
  }).pipe(Effect.scoped),
)

it.effect("posted from a form, the handler reads the form's request", () =>
  Effect.gen(function* () {
    const fetch = yield* makeServer
    seen.length = 0
    const response = yield* Effect.promise(() =>
      fetch("/_sigil/fn/whoAmI", {
        method: "POST",
        headers: {
          cookie: "user=linus",
          "content-type": "application/x-www-form-urlencoded",
          referer: "http://app.local/me",
        },
        body: "",
      }),
    )
    expect(response.status).toBe(303)
    expect(seen).toEqual(["linus"])
  }).pipe(Effect.scoped),
)
