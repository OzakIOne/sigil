import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { expect, vi } from "vitest"
import { start } from "sigil/dom"
import { ServerFn, ServerFns } from "sigil/fn"
import { History, Router } from "sigil/router"
import { addTodo, listTodos } from "../src/api.ts"
import { app } from "../src/pages.ts"
import { server } from "./app.ts"

/** The browser's `ServerFns`, its requests going to `call`. */
const client = (
  call: (path: string, init?: RequestInit) => Promise<Response>,
) =>
  ServerFn.layerClient.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        Reactivity.layer,
        FetchHttpClient.layer,
        Layer.succeed(FetchHttpClient.Fetch, ((
          input: RequestInfo | URL,
          init?: RequestInit,
        ) =>
          call(
            new URL(String(input), "http://todo.test").pathname,
            init,
          )) as typeof fetch),
      ),
    ),
  )

it.effect(
  "a server function call from the browser writes, normalized, and answers with the list",
  () =>
    Effect.gen(function* () {
      const { call, dispose } = server()
      yield* Effect.addFinalizer(() => Effect.promise(dispose))
      const todos = yield* Effect.gen(function* () {
        yield* addTodo({ id: "a", title: "  milk " })
        return yield* listTodos({})
      }).pipe(Effect.provide(client(call)))
      expect(todos).toEqual([{ id: "a", title: "milk", completed: false }])
    }).pipe(Effect.scoped),
)

it.effect(
  "the browser adopts the server's page without loading it or a mismatch",
  () =>
    Effect.gen(function* () {
      const { call, dispose } = server()
      yield* Effect.addFinalizer(() => Effect.promise(dispose))
      yield* addTodo({ id: "a", title: "milk" }).pipe(
        Effect.provide(client(call)),
      )
      const html = yield* Effect.promise(() => call("/").then((r) => r.text()))
      document.body.innerHTML = html.slice(
        html.indexOf("<body>") + 6,
        html.indexOf("</body>"),
      )
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          document.body.innerHTML = ""
        }),
      )
      const container = document.getElementById("app")!
      const label = container.querySelector("label")
      const warn = vi.spyOn(console, "log")
      // No call reaches a server: the page's data came with it.
      const nothing = Layer.succeed(
        ServerFns,
        ServerFns.of({ call: (fn) => Effect.die(`no call: ${fn.name}`) }),
      )
      yield* Layer.build(
        Layer.effectDiscard(start(container)).pipe(
          Layer.provide(Router.layer(app)),
          Layer.provide([History.layerMemory("/"), Reactivity.layer, nothing]),
        ),
      )
      const logged = warn.mock.calls.flat().join(" ")
      warn.mockRestore()
      expect(logged).not.toContain("SIGIL_")
      expect(container.querySelector("label")).toBe(label)
      expect(label!.textContent).toBe("milk")
    }).pipe(Effect.scoped),
)
