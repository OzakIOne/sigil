// Not a proof: the routes and service the proofs share. It compiles.
import { Context, Effect, Schema } from "effect"
import { Route } from "sigil/router"

export class Notes extends Context.Service<
  Notes,
  { readonly title: (id: number) => Effect.Effect<string> }
>()("forbidden/Notes") {}

export const rootRoute = Route.root()

export const homeRoute = Route.make(rootRoute, { path: "/" })

export const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.NumberFromString },
  search: {
    tab: Schema.String.pipe(
      Schema.withDecodingDefaultKey(Effect.succeed("info")),
    ),
  },
  loader: ({ params }) => Effect.succeed({ title: `Note ${params.id}` }),
})

export const key = Route.keys<{ notes: void; note: number }>()
