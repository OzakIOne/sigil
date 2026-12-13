import { Route } from "sigil/router"
import { rootRoute, todosRoute } from "./routes.ts"
import { TodoPage } from "./TodoPage.ts"

export { rootRoute }
export const pages = [Route.page(todosRoute, TodoPage)]
