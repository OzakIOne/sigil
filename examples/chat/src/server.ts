import { NodeHttpServer } from "@effect/platform-node"
import { Effect, Queue, Scope, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { Port } from "sigil/port"
import type { Connect, Plugin } from "vite"
import { makeStore, Refusal, type Store } from "./store.ts"
import { type ChatIn, chatPath, chatPort } from "./wire.ts"

/**
 * The chat's server: the chat port, served (`Port.serve`). Generation is a
 * job the store owns (store.ts); messages only start and stop it.
 *
 * - `GET /api/chat`: the list and every thread when it connects, then what
 *   changed after each change, and the answers to writes (to every tab: each
 *   answer carries the id its tab minted).
 * - `POST /api/chat`: Send, Stop, Retry, Watch.
 */
export const chatRoutes = (store: Store) => {
  const tabs = new Set<(message: ChatIn) => void>()
  const tell = (message: ChatIn) => {
    for (const tab of tabs) tab(message)
  }
  return Port.serve(chatPort, {
    path: chatPath,
    events: () =>
      Stream.callback<ChatIn>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const push = (message: ChatIn) => Queue.offerUnsafe(queue, message)
            // What this tab was last sent, to send only what changed.
            let threads = ""
            const views = new Map<string, string>()
            const changed = () => {
              const list = store.threads()
              const encoded = JSON.stringify(list)
              if (encoded !== threads) {
                threads = encoded
                push({ _tag: "Threads", threads: list })
              }
              for (const { id } of list) {
                const view = store.thread(id)
                const json = JSON.stringify(view)
                if (views.get(id) === json) continue
                views.set(id, json)
                push({ _tag: "Thread", id, view })
              }
            }
            tabs.add(push)
            const unsubscribe = store.subscribe(changed)
            changed()
            return () => {
              unsubscribe()
              tabs.delete(push)
            }
          }),
          (stop) => Effect.sync(stop),
        ),
      ),
    receive: (message) =>
      Effect.sync(() => {
        switch (message._tag) {
          case "Send": {
            const sent = store.send(message)
            tell(
              sent instanceof Refusal
                ? { _tag: "Refused", id: message.id, message: sent.message }
                : { _tag: "Accepted", id: message.id, threadId: sent.threadId },
            )
            return
          }
          case "Stop":
            return store.stop(message.replyId)
          case "Retry": {
            const refused = store.retry(message.replyId)
            if (refused !== undefined)
              tell({
                _tag: "Refused",
                id: message.replyId,
                message: refused.message,
              })
            return
          }
          case "Watch":
            return tell({
              _tag: "Thread",
              id: message.threadId,
              view: store.thread(message.threadId),
            })
        }
      }),
  })
}

// @effect-diagnostics-next-line processEnv:off -- a dev knob read by the Vite plugin
const pace = Number(process.env["CHAT_PACE"] ?? 40)

/** The routes as a Connect middleware, for the Vite dev and preview servers; a request they do not serve goes on. */
const middleware = Effect.gen(function* () {
  const scope = yield* Scope.make()
  const store = makeStore({ fork: Effect.runFork, pace })
  const app = yield* HttpRouter.toHttpEffect(chatRoutes(store)).pipe(
    Scope.provide(scope),
  )
  const handler = yield* NodeHttpServer.makeHandler(app, { scope })
  const use: Connect.NextHandleFunction = (request, response, next) =>
    request.url?.startsWith(chatPath) ? handler(request, response) : next()
  return use
})

/** Serves the chat from a Connect server: the Effect handler is made once, on the first request. */
const serveChat = (server: { readonly middlewares: Connect.Server }) => {
  let handle: Promise<Connect.NextHandleFunction> | undefined
  server.middlewares.use((request, response, next) => {
    handle ??= Effect.runPromise(middleware)
    void handle.then((use) => use(request, response, next))
  })
}

/** `CHAT_PACE=<ms>` sets the gap between tokens (40 ms). */
export const chatServer = (): Plugin => ({
  name: "sigil-chat-server",
  configureServer: serveChat,
  configurePreviewServer: serveChat,
})
