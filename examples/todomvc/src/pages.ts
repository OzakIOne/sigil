import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { rootRoute, todosRoute } from "./routes.ts"
import { TodoPage } from "./TodoPage.ts"

/** What each route renders: the same pages in the browser and on the server. */
export const pages = [
  Route.page(todosRoute, TodoPage, {
    // The loader's typed failure: `TodosUnavailable`, or the call's own.
    error: ({ error, reset }) =>
      h.div(
        { role: "alert" },
        h.p(
          error._tag === "TodosUnavailable"
            ? `The todos could not be loaded: ${error.reason}`
            : "The server could not be reached.",
        ),
        h.button({ onClick: reset }, "Retry"),
      ),
  }),
] as const

export const app = { root: rootRoute, pages }
