// A loader calls a server function in a render outside a request, with no `ServerFns` provided (SIGIL_MISSING_SERVICE).
import { Effect, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { h } from "sigil/dom"
import { ServerFn } from "sigil/fn"
import { Route } from "sigil/router"
import { renderPage } from "sigil/server"
import { rootRoute } from "./notes.ts"

const title = ServerFn.make("title", { payload: {}, success: Schema.String })
const titleRoute = Route.make(rootRoute, {
  path: "title",
  loader: () => title({}),
  schema: Schema.String,
})
const pages = [Route.page(titleRoute, (match) => h.h1(match.data))]

export const main = () =>
  Effect.runPromise(
    renderPage("/title", { root: rootRoute, pages }).pipe(
      Effect.provide(Reactivity.layer),
    ),
  )
