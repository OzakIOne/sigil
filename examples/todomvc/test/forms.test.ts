// @vitest-environment node
// Node's Request: happy-dom's drops the Referer header, as a browser's fetch does.
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { server } from "./app.ts"

/** A form posted without the script, from the page at `from`. */
const form = (fields: Record<string, string>, from = "http://todo.test/") => ({
  method: "POST",
  headers: {
    "content-type": "application/x-www-form-urlencoded",
    referer: from,
  },
  body: new URLSearchParams(fields).toString(),
})

it.effect(
  "without the script, each form writes and comes back to the page",
  () =>
    Effect.gen(function* () {
      const { call, dispose } = server()
      yield* Effect.addFinalizer(() => Effect.promise(dispose))
      const text = (path: string) =>
        Effect.promise(() => call(path).then((r) => r.text()))
      // The page's forms post to the server functions.
      const empty = yield* text("/")
      expect(empty).toContain(
        '<form method="post" action="/_sigil/fn/addTodo" enctype="application/x-www-form-urlencoded">',
      )
      const added = yield* Effect.promise(() =>
        call(
          "/_sigil/fn/addTodo",
          form({ title: " walk " }, "http://todo.test/?show=active"),
        ),
      )
      expect(added.status).toBe(303)
      expect(added.headers.get("location")).toBe("/?show=active")
      const page = yield* text("/")
      const id = /name="id" value="([^"]+)"/.exec(page)![1]!
      expect(page).toContain("<label>walk</label>")
      expect(page).toContain('action="/_sigil/fn/toggleTodo"')
      expect(page).toContain('name="completed" value="true"')
      yield* Effect.promise(() =>
        call("/_sigil/fn/toggleTodo", form({ id, completed: "true" })),
      )
      const completed = yield* text("/?show=completed")
      expect(completed).toContain('class="todo completed"')
      expect(completed).toContain("<title>sigil • TodoMVC</title>")
      // Back to a page of this site only, whatever the Referer's host.
      const away = yield* Effect.promise(() =>
        call(
          "/_sigil/fn/toggleTodo",
          form({ id, completed: "false" }, "http://evil.test/steal"),
        ),
      )
      expect(away.headers.get("location")).toBe("/steal")
      // A field the Schema refuses is not written.
      const refused = yield* Effect.promise(() =>
        call("/_sigil/fn/toggleTodo", form({ id, completed: "maybe" })),
      )
      expect(refused.status).toBe(400)
      // One form per row: its delete button posts the same fields to removeTodo.
      yield* Effect.promise(() =>
        call("/_sigil/fn/addTodo", form({ title: "run" })),
      )
      const two = yield* text("/")
      expect(two).toContain('formaction="/_sigil/fn/removeTodo"')
      const runId = [...two.matchAll(/name="id" value="([^"]+)"/g)][1]![1]!
      const removed = yield* Effect.promise(() =>
        call("/_sigil/fn/removeTodo", form({ id: runId, completed: "true" })),
      )
      expect(removed.status).toBe(303)
      expect(yield* text("/")).not.toContain("<label>run</label>")
      yield* Effect.promise(() =>
        call("/_sigil/fn/toggleAll", form({ completed: "true" })),
      )
      yield* Effect.promise(() => call("/_sigil/fn/clearCompleted", form({})))
      expect(yield* text("/")).not.toContain("<label>")
    }).pipe(Effect.scoped),
)
