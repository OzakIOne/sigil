import { NodeHttpServer } from "@effect/platform-node"
import { Effect, Option, Queue, Schema, Scope, Stream } from "effect"
import { HttpRouter, HttpServerRequest } from "effect/http"
import { Port } from "sigil/port"
import type { Connect, Plugin } from "vite"
import { type Db, makeDb, Rejected } from "./db.ts"
import { Member } from "./types.ts"
import { type BoardMessage, boardPath, boardPort } from "./wire.ts"

const decodeMember = Schema.decodeUnknownOption(Member)

/**
 * The board's server: the board port, served (`Port.serve`).
 *
 * - `GET /api/board?client=&name=`: the board after every change, and the
 *   refusals of this client's writes. Holding it open is being present.
 * - `POST /api/board`: one write. Committed after `slow` ms; a refused one
 *   is told on the writer's stream.
 */
export const boardRoutes = (db: Db, slow = 0) => {
  const refusals = new Map<string, Set<(message: BoardMessage) => void>>()
  return Port.serve(boardPort, {
    path: boardPath,
    events: () =>
      Stream.unwrap(
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const query = new URL(request.url, "http://board.local").searchParams
          const client = query.get("client")
          const member = decodeMember({ id: client, name: query.get("name") })
          return Stream.callback<BoardMessage>((queue) =>
            Effect.acquireRelease(
              Effect.sync(() => {
                const leave = Option.isSome(member)
                  ? db.join(member.value)
                  : () => {}
                const push = () =>
                  Queue.offerUnsafe(queue, {
                    _tag: "Board",
                    board: db.view(client),
                  })
                const refuse = (message: BoardMessage) =>
                  Queue.offerUnsafe(queue, message)
                const mine = refusals.get(client ?? "") ?? new Set()
                refusals.set(client ?? "", mine.add(refuse))
                const unsubscribe = db.subscribe(push)
                push()
                return () => {
                  unsubscribe()
                  mine.delete(refuse)
                  leave()
                }
              }),
              (stop) => Effect.sync(stop),
            ),
          )
        }),
      ),
    receive: ({ client, write }) =>
      Effect.sleep(slow).pipe(
        Effect.andThen(
          Effect.sync(() => {
            try {
              db.commit(client, write)
            } catch (error) {
              if (!(error instanceof Rejected)) throw error
              for (const refuse of refusals.get(client) ?? [])
                refuse({
                  _tag: "Refused",
                  mutation: write.mutation,
                  message: error.message,
                })
            }
          }),
        ),
      ),
  })
}

/** The routes as a Connect middleware, for the Vite dev and preview servers; a request they do not serve goes on. */
// @effect-diagnostics-next-line processEnv:off -- a dev knob read by the Vite plugin
const slow = Number(process.env["BOARD_SLOW"] ?? 0)

const middleware = Effect.gen(function* () {
  const scope = yield* Scope.make()
  const app = yield* HttpRouter.toHttpEffect(boardRoutes(makeDb(), slow)).pipe(
    Scope.provide(scope),
  )
  const handler = yield* NodeHttpServer.makeHandler(app, { scope })
  const use: Connect.NextHandleFunction = (request, response, next) =>
    request.url?.startsWith(boardPath) ? handler(request, response) : next()
  return use
})

/** Serves the board from a Connect server: the Effect handler is made once, on the first request. */
const serveBoard = (server: { readonly middlewares: Connect.Server }) => {
  let handle: Promise<Connect.NextHandleFunction> | undefined
  server.middlewares.use((request, response, next) => {
    handle ??= Effect.runPromise(middleware)
    void handle.then((use) => use(request, response, next))
  })
}

/** `BOARD_SLOW=<ms>` delays every write, so the gap between shown and confirmed is wide enough to see. */
export const boardServer = (): Plugin => ({
  name: "sigil-board-server",
  configureServer: serveBoard,
  configurePreviewServer: serveBoard,
})
