import { Schema } from "effect"
import { Route } from "sigil/router"
import { getNote } from "./notes.ts"

export const rootRoute = Route.root()

export const indexRoute = Route.make(rootRoute, { path: "/" })

export const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) => getNote(params.id),
})
