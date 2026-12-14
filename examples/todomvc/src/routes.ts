import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { Filter, key, Todos } from "./Todo.ts"
import { listTodos } from "./api.ts"

export const rootRoute = Route.root({
  notFoundComponent: () => h.p("Nothing here."),
  // The app's fallback, for a bug: the list's failure is its page's `error`.
  errorComponent: () => h.p({ role: "alert" }, "Something went wrong."),
})

/**
 * The one page. The filter is a typed search param (`/?show=active`; `all`
 * is the default, left out of URLs) and not a loader dep, so changing it
 * never reloads. The loader runs on the server for the first page and in the
 * browser after; `schema` lets the server hand its data over, and the key
 * reloads it when any page writes.
 */
export const todosRoute = Route.make(rootRoute, {
  path: "/",
  search: {
    show: Route.withDefault(Filter, "all"),
  },
  loader: () => listTodos({}),
  schema: Todos,
  reactivityKeys: () => [key("todos")],
  meta: () => ({ title: "sigil • TodoMVC" }),
})
