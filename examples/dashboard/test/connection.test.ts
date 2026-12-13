import { assert, it } from "@effect/vitest"
import { Effect } from "effect"
import { Actor, simulate } from "sigil/machine"
import { TestClock } from "effect/testing"
import { ConnectionEvent, connection } from "../src/connection.ts"
import { Market, quotes } from "../src/Market.ts"

it.effect("the price stream lives exactly as long as the Live state", () =>
  Effect.gen(function* () {
    // The quotes machine counts the updates the Live connection delivers.
    const prices = yield* Actor.make(quotes)
    const ticks = () => prices.state().ticks
    const feed = yield* Actor.make(connection)
    feed.send.Connect()
    // connect takes 400 ms; a failed first attempt retries after 800 ms and the second always succeeds
    for (let i = 0; i < 20 && !feed.matches("Live"); i++)
      yield* TestClock.adjust(100)
    assert.isTrue(feed.matches("Live"))
    const before = ticks()
    yield* TestClock.adjust(1000)
    assert.isAtLeast(ticks() - before, 9)
    feed.send.Pause()
    const paused = ticks()
    yield* TestClock.adjust(5000)
    assert.strictEqual(ticks(), paused)
    feed.send.Resume()
    yield* TestClock.adjust(500)
    assert.isAbove(ticks(), paused)
    feed.send.Disconnect()
    assert.strictEqual(feed.state()._tag, "Offline")
  }).pipe(Effect.scoped, Effect.provide(Market.layerSimulated(100))),
)

it.effect("transition paths are checked without running any work", () =>
  Effect.gen(function* () {
    const result = yield* simulate(connection, [
      ConnectionEvent.Connect,
      ConnectionEvent.Failed,
      ConnectionEvent.Retry,
      ConnectionEvent.Disconnect,
    ])
    assert.deepStrictEqual(
      result.states.map((state) => state._tag),
      ["Offline", "Connecting", "Retrying", "Connecting", "Offline"],
    )
  }),
)
