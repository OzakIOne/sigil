import { Layer } from "effect"
import { HttpRouter } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { Live, renderDocument } from "sigil/server"
import { app } from "../src/pages.ts"
import { backend } from "../src/server/backend.ts"

/**
 * The server as `src/server.ts` assembles it (its template inline, the list
 * in memory), as a web handler, called as a browser would.
 */
export const server = () => {
  const { handler, dispose } = HttpRouter.toWebHandler(
    Layer.mergeAll(
      HttpRouter.add("GET", "/*", (request) =>
        renderDocument(request.url, {
          ...app,
          template: `<html><head><title>x</title></head><body><div id="app"><!--app--></div></body></html>`,
        }),
      ),
      Live.route("/live"),
    ).pipe(Layer.provideMerge(backend(KeyValueStore.layerMemory))),
    { disableLogger: true },
  )
  const call = (path: string, init?: RequestInit) =>
    handler(new Request(`http://todo.test${path}`, init))
  return { call, dispose }
}
