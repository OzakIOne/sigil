// A view that needs a service is given to `renderTreeUnsafe`, which cannot provide it (SIGIL_NEEDS_RENDER).
import { Effect } from "effect"
import { h } from "sigil/dom"
import { component } from "sigil/render"
import { renderTreeUnsafe } from "sigil/tree"
import { Notes } from "./notes.ts"

const Title = component(() =>
  Notes.use((notes) => Effect.map(notes.title(1), (title) => h.h1(title))),
)

export const main = () => renderTreeUnsafe(Title())
