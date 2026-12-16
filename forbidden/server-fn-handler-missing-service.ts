// A server function's handler reads a service that neither the app's Layer nor a request middleware provides (SIGIL_MISSING_SERVICE).
import { Layer, Schema } from "effect"
import { HttpRouter } from "effect/http"
import { ServerFn } from "sigil/fn"
import { Live, serverFns } from "sigil/server"
import { Notes, rootRoute } from "./notes.ts"

const title = ServerFn.make("title", { payload: {}, success: Schema.String })

const app = HttpRouter.toWebHandler(
  serverFns([title.implement(() => Notes.use((notes) => notes.title(1)))], {
    root: rootRoute,
    pages: [],
  }).pipe(Layer.provideMerge(Live.layer())),
)

export const answer = (request: Request) => app.handler(request)
