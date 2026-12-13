// A component reads a service that nothing provides to `render` (SIGIL_MISSING_SERVICE).
import { Effect } from "effect"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"
import { Notes } from "./notes.ts"

const Title = component(() =>
  Notes.use((notes) => Effect.map(notes.title(1), (title) => h.h1(title))),
)

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(Title(), el)))
