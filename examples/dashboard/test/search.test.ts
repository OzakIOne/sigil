import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { Port } from "sigil/port"
import { App } from "../src/App.ts"
import { Market, quoteFeed } from "../src/Market.ts"

const type = (input: HTMLInputElement, value: string) => {
  input.value = value
  input.dispatchEvent(new Event("input"))
}

it.effect("typing debounces the search and interrupts a superseded one", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(App(), container)
    const input = container.querySelector<HTMLInputElement>("input")!
    const status = () => container.querySelectorAll("p")[1]!.textContent
    const results = () =>
      [...container.querySelectorAll("ul li")].map((li) => li.textContent)
    // The first search ("") runs at once and lists every symbol.
    yield* TestClock.adjust(200)
    expect(results()).toHaveLength(8)
    // Keystrokes within 200 ms restart the wait: no search starts.
    type(input, "s")
    yield* TestClock.adjust(100)
    type(input, "sc")
    yield* TestClock.adjust(250)
    expect(status()).toBe("searching… 0 superseded searches interrupted")
    // Typing while "sc" is searched interrupts it.
    type(input, "s")
    expect(status()).toBe("1 superseded searches interrupted")
    yield* TestClock.adjust(1000)
    expect(results()).toEqual(["SGNL", "SCHM", "STRM", "SCOP"])
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.merge(Market.layer, Port.app(quoteFeed).layer)),
  ),
)
