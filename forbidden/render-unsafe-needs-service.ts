// A view that needs a service is given to `renderUnsafe`, which cannot provide it (SIGIL_NEEDS_RENDER).
import { Effect } from "effect"
import { h, renderUnsafe } from "sigil/dom"
import { component } from "sigil/render"
import { Notes } from "./notes.ts"

const Title = component(() =>
  Notes.use((notes) => Effect.map(notes.title(1), (title) => h.h1(title))),
)

export const main = (el: HTMLElement) => renderUnsafe(h.main(Title()), el)
