import { Route } from "sigil/router"
import { rootRoute, todosRoute } from "./routes.ts"
import { TodoPage } from "./TodoPage.ts"

/** What each route renders: the same pages in the browser and on the server. */
export const pages = [Route.page(todosRoute, TodoPage)] as const

export const app = { root: rootRoute, pages }
