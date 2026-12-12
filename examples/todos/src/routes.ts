import { Effect, Schema } from "effect"
import { Route } from "sigil/router"
import { load } from "./Todos.ts"

export const Filter = Schema.Literals(["all", "active", "done"])
export type Filter = typeof Filter.Type

export const rootRoute = Route.root()

/**
 * The filter lives in the URL: `/?filter=done`. `all` is the default, so it is
 * left out. The loader reads the saved list once; the page's machine owns it after.
 */
export const todosRoute = Route.make(rootRoute, {
  path: "/",
  search: {
    filter: Filter.pipe(
      Schema.withDecodingDefaultKey(Effect.succeed("all" as const)),
    ),
  },
  loader: () => load,
  meta: () => ({ title: "sigil todos" }),
})
