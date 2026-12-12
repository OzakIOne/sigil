// A page reads data its own route does not load: another route's data is not expressible (rule 4).
import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { homeRoute } from "./notes.ts"

export const page = Route.page(homeRoute, (match) =>
  h.h1(() => match.data().title),
)
