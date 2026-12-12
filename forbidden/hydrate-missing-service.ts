// `hydrate` adopts a view whose service nothing provides (SIGIL_MISSING_SERVICE).
import { Effect } from "effect"
import { component, h, hydrate } from "sigil/dom"
import { Notes } from "./notes.ts"

const Title = component(() =>
  Notes.use((notes) => Effect.map(notes.title(1), (title) => h.h1(title))),
)

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(hydrate(Title(), el)))
