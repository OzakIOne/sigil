import { it } from "@effect/vitest"
import { Effect, Queue, Stream } from "effect"
import { expect } from "vitest"
import { type Key, renderTerminal } from "@sigil/terminal"
import { App } from "../src/app.ts"

it.live("the Todos panel adds, toggles and deletes with keys", () =>
  Effect.gen(function* () {
    const keys = yield* Queue.unbounded<Key>()
    const terminal = yield* renderTerminal(
      App({ keys: Stream.fromQueue(keys) }),
      { stdout: { write: () => undefined }, width: 40 },
    )
    const press = (...names: ReadonlyArray<string>) =>
      Effect.andThen(
        Queue.offerAll(
          keys,
          names.map((key) => ({ key, ctrl: false })),
        ),
        Effect.sleep("5 millis"),
      )
    const todos = () =>
      terminal
        .frame()
        .filter((line) => line.includes("["))
        .map((line) => line.replace(/[│]/g, "").trim())
    yield* press("ArrowRight", "ArrowRight")
    expect(todos()).toEqual([
      "[x] Port the renderer",
      "[ ] Paint with ANSI",
      "[ ] Ship the demo",
    ])
    // Add selects the new todo; space toggles it; d deletes it and selects the last one left.
    yield* press("a", " ")
    expect(todos().at(-1)).toBe("[x] Todo #4")
    yield* press("ArrowUp", "d")
    expect(todos()).toEqual([
      "[x] Port the renderer",
      "[ ] Paint with ANSI",
      "[x] Todo #4",
    ])
  }).pipe(Effect.scoped),
)
