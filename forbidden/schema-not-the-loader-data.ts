// A route's `schema` does not describe what its loader returns (route `schema`).
import { Effect, Schema } from "effect"
import { Route } from "sigil/router"
import { rootRoute } from "./notes.ts"

export const route = Route.make(rootRoute, {
  path: "x",
  loader: () => Effect.succeed({ title: "a" }),
  schema: Schema.Struct({ title: Schema.Number }),
})
