// A page's `error` reads a field its route's typed failures do not have (TS2339).
import { Data, Effect } from "effect"
import { h } from "sigil/dom"
import { Route } from "sigil/router"
import { rootRoute } from "./notes.ts"

class Offline extends Data.TaggedError("Offline")<{
  readonly retryIn: number
}> {}
const feedRoute = Route.make(rootRoute, {
  path: "feed",
  loader: () => Effect.fail(new Offline({ retryIn: 3 })),
})
export const feedPage = Route.page(feedRoute, () => h.p("feed"), {
  error: ({ error }) => h.p(`status ${error.status}`),
})
