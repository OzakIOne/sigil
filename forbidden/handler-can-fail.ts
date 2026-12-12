// An `on*` handler is an Effect that can fail: a handler must handle its failures first.
import { Data, Effect } from "effect"
import { h, render } from "sigil/dom"

class SaveFailed extends Data.TaggedError("SaveFailed") {}

const save = Effect.fail(new SaveFailed())

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(h.button({ onClick: save }, "Save"), el)))
