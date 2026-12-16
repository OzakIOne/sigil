import { Cause, Effect, Layer } from "effect"
import { type Headers, HttpRouter, HttpServerResponse } from "effect/http"
import { RpcGroup, RpcSerialization, RpcServer } from "effect/rpc"
import {
  decodeForm,
  fnPath,
  hrefHeader,
  type Implementation,
  ServerFns,
} from "../fn/fn.ts"
import { originHeader } from "../live/live.ts"
import type { Page } from "../router/route.ts"
import type { RouterOptions } from "../router/router.ts"
import { Live, LiveOrigin } from "./live.ts"
import { type ServerServices, singleFlight } from "./render.ts"

type ServicesOfImplementations<I> =
  I extends ReadonlyArray<Implementation<infer R>> ? R : never

/** The page a form was posted from, as a path on this server: where its `303` goes. */
const backTo = (referer: string | undefined): string => {
  if (referer === undefined) return "/"
  const url = new URL(referer, "http://sigil.local")
  return `${url.pathname}${url.search}`
}

/**
 * The server side of server functions: `ServerFns` runs each call with its
 * handler (`fn.implement(handler)`), so loaders that call one during a
 * server render run it in place, and the routes the browser reaches:
 *
 * - `POST /_sigil/fn`: the Effect RPC of every function. The answer carries
 *   the call's value and, when the browser sent the page it shows, the new
 *   data of that page's loaders whose reactivity keys the write invalidated
 *   (`singleFlight`); the keys go to other tabs through the live channel,
 *   except to the page that called.
 * - `POST /_sigil/fn/<name>`: the function's form, posted without
 *   JavaScript: its fields are decoded with the function's `payload`, the
 *   handler runs, and the answer is a `303` back to the page (its
 *   `Referer`), which the browser loads again with the new data. Fields that
 *   do not decode, or a handler that fails, answer `400` with the reason.
 *
 * A handler runs with its services on top of the caller's: in a server
 * render, an RPC call and a form post, it reads the request it serves
 * (`HttpServerRequest`: cookies, headers).
 *
 * Needs `Live` (`Live.layer()`), whose `Reactivity` collects the keys, and
 * the services of the handlers and of the pages.
 */
export const serverFns = <
  const Implementations extends ReadonlyArray<Implementation<unknown>>,
  const Pages extends ReadonlyArray<Page<unknown>>,
>(
  implementations: Implementations,
  options: RouterOptions<Pages>,
): Layer.Layer<
  ServerFns,
  never,
  | HttpRouter.HttpRouter
  | Live
  | ServicesOfImplementations<Implementations>
  | Exclude<ServerServices<Pages>, ServerFns>
> => {
  const byName = new Map(
    implementations.map((implementation) => [
      implementation.fn.name,
      implementation,
    ]),
  )
  const direct = Layer.effect(
    ServerFns,
    Effect.gen(function* () {
      const context =
        yield* Effect.context<ServicesOfImplementations<Implementations>>()
      return ServerFns.of({
        call: (fn, input) =>
          Effect.provideContext(
            byName.get(fn.name)!.handler(input) as Effect.Effect<
              unknown,
              unknown,
              ServicesOfImplementations<Implementations>
            >,
            context,
          ),
      })
    }),
  )
  const group = RpcGroup.make(
    ...implementations.map((implementation) => implementation.fn.rpc),
  )
  const handlers = group.toLayer(
    Effect.succeed(
      Object.fromEntries(
        implementations.map((implementation) => [
          implementation.fn.name,
          (
            payload: unknown,
            { headers }: { readonly headers: Headers.Headers },
          ) =>
            singleFlight(implementation.handler(payload), {
              ...options,
              href: headers[hrefHeader],
            }).pipe(Effect.provideService(LiveOrigin, headers[originHeader])),
        ]),
      ),
    ) as never,
  )
  const rpc = RpcServer.layerHttp({
    group,
    path: fnPath,
    protocol: "http",
  }).pipe(Layer.provide([handlers, RpcSerialization.layerJson]))
  const forms = Layer.effectDiscard(
    Effect.gen(function* () {
      const router = yield* HttpRouter.HttpRouter
      const fns = yield* ServerFns
      for (const { fn } of implementations)
        yield* router.add("POST", `${fnPath}/${fn.name}`, (request) =>
          Effect.gen(function* () {
            const input = yield* decodeForm(fn, yield* request.urlParamsBody)
            yield* fns.call(fn, input)
            return HttpServerResponse.redirect(
              backTo(request.headers.referer),
              {
                status: 303,
              },
            )
          }).pipe(
            Effect.catch((error: unknown) =>
              Effect.succeed(
                HttpServerResponse.text(
                  Cause.pretty(Cause.fail(error)).split("\n")[0]!,
                  { status: 400 },
                ),
              ),
            ),
          ),
        )
    }),
  )
  return Layer.mergeAll(rpc, forms).pipe(Layer.provideMerge(direct)) as never
}
