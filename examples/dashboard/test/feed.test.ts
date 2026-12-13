// @effect-diagnostics-next-line nodeBuiltinImport:off -- NodeHttpServer takes a Node server
import { createServer } from "node:http"
import { NodeHttpClient, NodeHttpServer } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import { Context, Effect, Layer, Stream } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { Actor, simulate } from "sigil/machine"
import { Port } from "sigil/port"
import { FeedEvent, feed } from "../src/feed.ts"
import { quoteFeed } from "../src/Market.ts"
import { quoteRoutes, randomQuotes } from "../src/quotesServer.ts"

const until = Effect.fnUntraced(function* (ok: () => boolean, what: string) {
  for (let i = 0; i < 400; i++) {
    if (ok()) return
    yield* Effect.sleep(5)
  }
  throw new Error(`timed out waiting: ${what}`)
})

it.live(
  "Live listens to the server's quotes; Pause closes the connection, Resume opens it again",
  () =>
    Effect.gen(function* () {
      // The server side as the Vite plugin serves it, on a real port; `open` counts the streams being sent.
      let open = 0
      const walk = randomQuotes(10)
      const counted = () =>
        walk().pipe(
          Stream.onStart(Effect.sync(() => open++)),
          Stream.ensuring(Effect.sync(() => open--)),
        )
      const server = yield* Layer.build(
        HttpRouter.serve(quoteRoutes(counted), {
          disableLogger: true,
          disableListenLog: true,
        }).pipe(
          Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0 })),
        ),
      )
      const origin = HttpServer.formatAddress(
        Context.get(server, HttpServer.HttpServer).address,
      )
      const app = Port.layerEventSource(quoteFeed, `${origin}/api/quotes`).pipe(
        Layer.provide(NodeHttpClient.layerNodeHttp),
      )

      yield* Effect.gen(function* () {
        const handle = yield* Actor.make(feed)
        const ticks = () => handle.state().ticks
        assert.strictEqual(open, 0)
        handle.send.Connect()
        yield* until(() => ticks() >= 3, "three updates")
        const state = handle.state()
        assert.strictEqual(state._tag === "Live" && state.link, "Open")
        assert.strictEqual(open, 1)

        handle.send.Pause()
        yield* until(() => open === 0, "the connection to close")
        const paused = ticks()
        yield* Effect.sleep(50)
        assert.strictEqual(ticks(), paused)

        handle.send.Resume()
        yield* until(() => ticks() > paused, "updates again")
        handle.send.Disconnect()
        assert.strictEqual(handle.state()._tag, "Offline")
        yield* until(() => open === 0, "the connection to close")
      }).pipe(Effect.scoped, Effect.provide(app))
    }).pipe(Effect.scoped),
)

it.effect("transition paths are checked without running any work", () =>
  Effect.gen(function* () {
    const result = yield* simulate(feed, [
      FeedEvent.Connect,
      FeedEvent.Link({ status: "Reconnecting" }),
      FeedEvent.Pause,
      FeedEvent.Resume,
      FeedEvent.Disconnect,
    ])
    assert.deepStrictEqual(
      result.states.map((state) =>
        state._tag === "Live" ? `Live ${state.link}` : state._tag,
      ),
      [
        "Offline",
        "Live Connecting",
        "Live Reconnecting",
        "Paused",
        "Live Connecting",
        "Offline",
      ],
    )
  }),
)
