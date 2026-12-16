import { Layer } from "effect"
import { ServerFn } from "sigil/fn"
import { Live, serverFns } from "sigil/server"
import { createNote, getNote, listNotes } from "./api.ts"
import { Notes } from "./Notes.ts"
import { pages, rootRoute } from "./routes.tsx"

/** The server functions' handlers, on the `Notes` database. */
export const handlers = [
  listNotes.implement(({ query }) => Notes.use((notes) => notes.list(query))),
  getNote.implement(({ id }) => Notes.use((notes) => notes.get(id))),
  createNote.implement(({ title }) =>
    Notes.use((notes) => notes.create(title)),
  ),
] as const

/**
 * The handlers' Layer: it serves them on the app's `HttpRouter`, gives each
 * request their `ServerFns` (a loader runs them in place during a server
 * render), and provides `Notes` and the `Reactivity` (`Live`) whose keys their
 * writes invalidate.
 */
export const backend = serverFns(handlers, { root: rootRoute, pages }).pipe(
  Layer.provideMerge(Notes.layer),
  Layer.provideMerge(Live.layer()),
)

/** The handlers run in place, outside a request, with the same services: the browser's tests. */
export const inPlace = ServerFn.layerInPlace(handlers).pipe(
  Layer.provideMerge(Notes.layer),
  Layer.provideMerge(Live.layer()),
)
