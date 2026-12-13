import { it } from "@effect/vitest"
import { Context, Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Reactivity } from "effect/reactivity"
import { expect, vi } from "vitest"
import { hydrate, provideService } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import { app } from "../src/pages.ts"
import { makeHandler, Template } from "../src/server/handler.ts"
import { TodoList, TodoWrites } from "../src/Todos.ts"

const template = `<div id="app"><!--app-html--></div><!--app-state--><title>x</title>`

/** The server with an empty store in memory, called as a browser would. */
const server = () => {
  const { handler, dispose } = makeHandler(KeyValueStore.layerMemory)
  const call = (path: string, init?: RequestInit) =>
    handler(
      new Request(`http://todo.test${path}`, init),
      Context.make(Template, template),
    )
  return { call, dispose }
}

const post = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
})

const form = (fields: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields).toString(),
})

it.effect("a JSON write answers with the list and the page's new data", () =>
  Effect.gen(function* () {
    const { call, dispose } = server()
    yield* Effect.addFinalizer(() => Effect.promise(dispose))
    const response = yield* Effect.promise(() =>
      call(
        "/api/todos",
        post({ write: { _tag: "Add", id: "a", title: "  milk " }, href: "/" }),
      ),
    )
    const answer = yield* Effect.promise(() => response.json())
    expect(answer.todos).toEqual([{ id: "a", title: "milk", completed: false }])
    expect(answer.state.keys).toEqual(["todos"])
    expect(answer.state.matches[0].data).toEqual(answer.todos)
    const list = yield* Effect.promise(() =>
      call("/api/todos").then((r) => r.json()),
    )
    expect(list).toEqual(answer.todos)
  }).pipe(Effect.scoped),
)

it.effect("without the script, forms write and come back to the page", () =>
  Effect.gen(function* () {
    const { call, dispose } = server()
    yield* Effect.addFinalizer(() => Effect.promise(dispose))
    const added = yield* Effect.promise(() =>
      call(
        "/api/todos/form",
        form({ _tag: "Add", title: "walk", back: "/?show=active" }),
      ),
    )
    expect(added.status).toBe(303)
    expect(added.headers.get("location")).toBe("/?show=active")
    const [todo] = yield* Effect.promise(() =>
      call("/api/todos").then((r) => r.json()),
    )
    yield* Effect.promise(() =>
      call(
        "/api/todos/form",
        form({ _tag: "Toggle", id: todo.id, completed: "true" }),
      ),
    )
    const page = yield* Effect.promise(() =>
      call("/?show=completed", { headers: { accept: "text/html" } }).then((r) =>
        r.text(),
      ),
    )
    expect(page).toContain("<label>walk</label>")
    expect(page).toContain('class="todo completed"')
    expect(page).toContain("<title>sigil • TodoMVC</title>")
    expect(page).toContain('name="back" value="/?show=completed"')
    // A form cannot send the browser to another site.
    const away = yield* Effect.promise(() =>
      call(
        "/api/todos/form",
        form({
          _tag: "Toggle",
          id: todo.id,
          completed: "true",
          back: "//evil.test",
        }),
      ),
    )
    expect(away.headers.get("location")).toBe("/")
    yield* Effect.promise(() =>
      call("/api/todos/form", form({ _tag: "ClearCompleted" })),
    )
    const empty = yield* Effect.promise(() =>
      call("/api/todos").then((r) => r.json()),
    )
    expect(empty).toEqual([])
  }).pipe(Effect.scoped),
)

it.effect("the browser adopts the server's page without a mismatch", () =>
  Effect.gen(function* () {
    const { call, dispose } = server()
    yield* Effect.addFinalizer(() => Effect.promise(dispose))
    yield* Effect.promise(() =>
      call(
        "/api/todos",
        post({ write: { _tag: "Add", id: "a", title: "milk" }, href: "/" }),
      ),
    )
    const html = yield* Effect.promise(() =>
      call("/", { headers: { accept: "text/html" } }).then((r) => r.text()),
    )
    const holder = document.createElement("div")
    holder.innerHTML = html
    const state = Router.readState({
      getElementById: (id) => holder.querySelector(`#${id}`),
    })!
    const container = holder.querySelector<HTMLElement>("#app")!
    const label = container.querySelector("label")
    const warn = vi.spyOn(console, "log")
    const browser = Layer.mergeAll(
      History.layerMemory("/"),
      Reactivity.layer,
      Layer.succeed(TodoList, TodoList.of({ list: Effect.die("no load") })),
      Layer.succeed(
        TodoWrites,
        TodoWrites.of({ send: () => Effect.die("no write") }),
      ),
    )
    yield* Effect.gen(function* () {
      const router = yield* Router
      yield* router.settled
      yield* hydrate(provideService(RouterView(), Router, router), container)
    }).pipe(
      Effect.provide(
        Router.layer({ ...app, state }).pipe(Layer.provideMerge(browser)),
      ),
    )
    const logged = warn.mock.calls.flat().join(" ")
    warn.mockRestore()
    expect(logged).not.toContain("SIGIL_HYDRATION_MISMATCH")
    expect(container.querySelector("label")).toBe(label)
  }).pipe(Effect.scoped),
)
