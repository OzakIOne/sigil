import { Route } from "sigil/router"

/** The app's reactivity keys: `key("notes")` for the list, `key("note", id)` for one note. */
export const key = Route.keys<{ readonly notes: void; readonly note: number }>()
