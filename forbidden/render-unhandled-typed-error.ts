// A component body can fail with a typed error that no `recover` handles, and it is rendered.
import { Data, Effect } from "effect"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"

class NoteMissing extends Data.TaggedError("NoteMissing") {}

const Title = component(() =>
  Effect.as(Effect.fail(new NoteMissing()), h.h1("title")),
)

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(Title(), el)))
