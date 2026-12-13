import { Layer } from "effect"
import { Live, serverFns } from "sigil/server"
import { createNote, getNote, listNotes } from "./api.ts"
import { Notes } from "./Notes.ts"
import { pages, rootRoute } from "./routes.tsx"

/**
 * The server functions' handlers, on the `Notes` database. Its Layer serves
 * them on the app's `HttpRouter`, runs them in place for a server render,
 * and provides the `Reactivity` (`Live`) whose keys their writes invalidate.
 */
export const backend = serverFns(
  [
    listNotes.implement(({ query }) => Notes.use((notes) => notes.list(query))),
    getNote.implement(({ id }) => Notes.use((notes) => notes.get(id))),
    createNote.implement(({ title }) =>
      Notes.use((notes) => notes.create(title)),
    ),
  ],
  { root: rootRoute, pages },
).pipe(Layer.provideMerge(Notes.layer), Layer.provideMerge(Live.layer()))
