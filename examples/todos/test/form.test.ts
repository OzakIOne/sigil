import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { renderDocument } from "sigil/server"
import { backend } from "../src/backend.ts"
import { pages, rootRoute } from "../src/pages.ts"

/** The app as `server.ts` serves it (its template inline), as a web handler. */
const app = HttpRouter.toWebHandler(
  HttpRouter.add("GET", "/*", (request) =>
    renderDocument(request.url, {
      root: rootRoute,
      pages,
      template: `<html><head><title>x</title></head><body><div id="app"><!--app--></div></body></html>`,
    }),
  ).pipe(Layer.provideMerge(backend)),
  { disableLogger: true },
)
const request = (path: string, init?: RequestInit) =>
  Effect.promise(() =>
    app.handler(new Request(new URL(path, "http://todos.local"), init)),
  )

it.effect(
  "without JavaScript, the new-todo form posts to addTodo, a row's buttons to toggleTodo and removeTodo, and the page the server renders shows it",
  () =>
    Effect.gen(function* () {
      const page = yield* request("/")
      const html = yield* Effect.promise(() => page.text())
      // The form posts to the server function, the field named as its payload.
      expect(html).toContain(
        '<form method="post" action="/_sigil/fn/addTodo" enctype="application/x-www-form-urlencoded">',
      )
      expect(html).toContain('name="title"')
      const posted = yield* request("/_sigil/fn/addTodo", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "title=buy+milk",
      })
      expect(posted.status).toBe(303)
      const reloaded = yield* request("/")
      const after = yield* Effect.promise(() => reloaded.text())
      expect(after).toContain(">buy milk</label>")
      expect(after).toContain("<strong>1</strong> item left")
      // A row is one form: its toggle and delete buttons post it to their own function.
      expect(after).toContain('formaction="/_sigil/fn/toggleTodo"')
      expect(after).toContain('formaction="/_sigil/fn/removeTodo"')
      const post = (path: string, body: string) =>
        request(path, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body,
        }).pipe(Effect.map((response) => response.status))
      expect(yield* post("/_sigil/fn/toggleTodo", "id=1")).toBe(303)
      const toggled = yield* request("/")
      expect(yield* Effect.promise(() => toggled.text())).toContain(
        "<strong>0</strong> items left",
      )
      // The id is a `Schema.Number`: a field that is not one is refused.
      expect(yield* post("/_sigil/fn/removeTodo", "id=one")).toBe(400)
      expect(yield* post("/_sigil/fn/removeTodo", "id=1")).toBe(303)
      const removed = yield* request("/")
      expect(yield* Effect.promise(() => removed.text())).not.toContain(
        ">buy milk</label>",
      )
    }).pipe(Effect.ensuring(Effect.promise(() => app.dispose()))),
)
