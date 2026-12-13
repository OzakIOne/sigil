import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { simulate } from "sigil/machine"
import { role, Scene, text } from "sigil/test"
import { Counter, counter } from "./Counter.ts"

// effect/ui: Counter.story.test.ts (a Story sends messages to `update`).
describe("Counter", () => {
  it.effect("increments, decrements past zero, and resets", () =>
    Effect.gen(function* () {
      const result = yield* simulate(counter, [
        counter.Event.Increment,
        counter.Event.Decrement,
        counter.Event.Decrement,
        counter.Event.Reset,
      ])
      assert.deepStrictEqual(
        result.states.map((state) => state.value.count),
        [0, 1, 0, -1, 0],
      )
    }),
  )

  // Not in effect/ui's suite: the same path through the page.
  it.effect("the buttons change the count and the title", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(Counter())
      yield* scene.click(role("button", { name: "+" }))
      yield* scene.click(role("button", { name: "+" }))
      yield* scene.click(role("button", { name: "-" }))
      yield* scene.expect(text("1")).toBeVisible
      assert.strictEqual(document.title, "Counter: 1")
      yield* scene.click(role("button", { name: "Reset" }))
      yield* scene.expect(text("0")).toBeVisible
    }).pipe(Effect.scoped),
  )
})
