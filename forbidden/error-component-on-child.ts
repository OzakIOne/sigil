// A child route takes `errorComponent`: only the root has it, typed failures go to the page's `error` (TS2353).
import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { rootRoute } from "./notes.ts"

export const adminRoute = Route.make(rootRoute, {
  path: "admin",
  errorComponent: () => h.p("broken"),
})
