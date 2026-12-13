import { Schema } from "effect"
import { Route } from "sigil/router"
import { loadTodos, Todos } from "./api.ts"

export const Filter = Schema.Literals(["all", "active", "done"])
export type Filter = typeof Filter.Type

export const rootRoute = Route.root()

/**
 * The filter lives in the URL: `/?filter=done`. `all` is the default, so it is
 * left out. The loader reads the saved list once (the server sends it with
 * the page, `schema`); the page's machine owns it after.
 */
export const todosRoute = Route.make(rootRoute, {
  path: "/",
  search: {
    filter: Route.withDefault(Filter, "all"),
  },
  loader: () => loadTodos({}),
  schema: Todos,
  meta: () => ({ title: "sigil todos" }),
})
