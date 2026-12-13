// An `on*` handler returns an Effect, which would never run: a handler returns nothing (TS2769: `h` finds no overload whose props take it).
import { Effect } from "effect"
import { h, render } from "sigil/dom"

const save = Effect.log("saving")

export const main = (el: HTMLElement) =>
  Effect.runFork(
    Effect.scoped(render(h.button({ onClick: () => save }, "Save"), el)),
  )
