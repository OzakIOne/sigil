import { assert, it } from "@effect/vitest"
import { Effect } from "effect"
import { role, Scene } from "sigil/test"
import { Counters } from "./Counters.ts"

// effect/ui: Counters.play.test.ts. A Play runs the real children; so does a scene.
const counter = (id: number) => role("group", { name: `Counter ${id}` })
const countOf = (id: number) => role("status").in(counter(id))
const increment = (id: number) =>
  role("button", { name: "Increment" }).in(counter(id))
const decrement = (id: number) =>
  role("button", { name: "Decrement" }).in(counter(id))
const remove = (id: number) =>
  role("button", { name: "Remove" }).in(counter(id))
const addCounter = role("button", { name: "+ Add Counter" })

it.effect(
  "adding, updating, and removing counters preserves each counter's count",
  () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(Counters())
      yield* scene.click(increment(1))
      yield* scene.click(decrement(3))
      yield* scene.expect(countOf(1)).toHaveText("1")
      yield* scene.expect(countOf(2)).toHaveText("0")
      yield* scene.expect(countOf(3)).toHaveText("-1")

      yield* scene.click(remove(2))
      // No `toBeAbsent`: `toBeAbsent` passes when nothing matches.
      yield* scene.expect(counter(2)).toBeAbsent
      yield* scene.expect(countOf(1)).toHaveText("1")
      yield* scene.expect(countOf(3)).toHaveText("-1")
      assert.strictEqual(document.title, "Counters (2)")

      yield* scene.click(addCounter)
      yield* scene.expect(countOf(4)).toHaveText("0")
    }).pipe(Effect.scoped),
)
