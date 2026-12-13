// `Route.redirect` gives a search field the target route does not have (rule 8).
import { Route } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const toNote = Route.redirect(noteRoute, {
  params: { id: 1 },
  search: { tabs: "info" },
})
