// `reactivityKeys` returns a plain string, not a key made by `Route.keys` (ReactivityKey).
import { Effect } from "effect"
import { Route } from "sigil/router"
import { rootRoute } from "./notes.ts"

export const route = Route.make(rootRoute, {
  path: "x",
  loader: () => Effect.void,
  reactivityKeys: () => ["note:3"],
})
