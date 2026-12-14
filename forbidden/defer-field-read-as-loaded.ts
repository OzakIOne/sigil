// A page reads a deferred field as if it had loaded: it is an `AsyncResult` that may still be loading (TS2339).
import { Effect } from "effect"
import { Route } from "sigil/router"
import { rootRoute } from "./notes.ts"

const invoiceRoute = Route.make(rootRoute, {
  path: "invoice",
  loader: () => Effect.succeed({ title: "Invoice" }),
  defer: () => ({ activity: Effect.succeed(["paid"]) }),
})
export const activityOf = (match: Route.MatchHandle<typeof invoiceRoute>) =>
  match.data().activity().value
