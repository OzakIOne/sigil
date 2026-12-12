// A component made for one route's match is the page of another route (rule 4).
import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { homeRoute, noteRoute } from "./notes.ts"

const NoteTitle = (match: Route.MatchHandle<typeof noteRoute>) =>
  h.h1(() => match.data().title)

export const page = Route.page(homeRoute, NoteTitle)
