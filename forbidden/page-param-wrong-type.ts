// A page treats a decoded number param as a string (rule 4: params are typed by their Schema).
import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const page = Route.page(noteRoute, (match) =>
  h.p(match.params.id.toUpperCase()),
)
