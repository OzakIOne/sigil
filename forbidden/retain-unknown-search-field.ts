// A route retains a search field it does not have (TS2322).
import { Schema } from "effect"
import { Route } from "sigil/router"
import { rootRoute } from "./notes.ts"

export const usersRoute = Route.make(rootRoute, {
  path: "users",
  search: { sortBy: Route.withDefault(Schema.String, "name") },
  retain: ["sortBy", "filter"],
})
