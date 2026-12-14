import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { Live } from "sigil/server"
import { expect } from "vitest"
import { Router, RouterView } from "sigil/router"
import { label, role, Scene, text } from "sigil/test"
import { app } from "../src/pages.ts"
import {
  applyWrite,
  key,
  normalize,
  type Todos,
  type Write,
} from "../src/Todo.ts"
import { TodosUnavailable, WriteRefused } from "../src/api.ts"
import { functions } from "../src/server/backend.ts"
import { Store } from "../src/server/Store.ts"

/**
 * The TodoMVC spec, as a user drives it, against the server functions'
 * handlers on an in-memory store: a load takes 50 ms, a write 100 ms and
 * invalidates the list's key as the real store does; a title with "refuse"
 * in it is refused.
 */
const backend = (start: Todos = []) => {
  const server = {
    todos: start,
    writes: [] as Array<string>,
    down: false,
  }
  const store = Layer.effect(
    Store,
    Effect.gen(function* () {
      const reactivity = yield* Reactivity.Reactivity
      return Store.of({
        list: Effect.suspend(() =>
          server.down
            ? Effect.fail(new TodosUnavailable({ reason: "disk full" }))
            : Effect.succeed(server.todos),
        ).pipe(Effect.delay(50)),
        apply: Effect.fnUntraced(
          function* (write: Write) {
            yield* Effect.sleep(100)
            if ("title" in write && write.title.includes("refuse"))
              return yield* new WriteRefused({
                reason: "The server refused it.",
              })
            server.writes.push(write._tag)
            const valid = normalize(write)
            if (valid !== undefined)
              server.todos = applyWrite(server.todos, valid)
            return server.todos
          },
          (apply) => reactivity.mutation([key("todos")], apply),
        ),
      })
    }),
  )
  const layer = functions.pipe(
    Layer.provide(HttpRouter.layer),
    Layer.provideMerge(store),
    Layer.provideMerge(Live.layer()),
  )
  return { server, layer }
}

const todo = (id: string, title: string, completed = false) => ({
  id,
  title,
  completed,
})

const open = Effect.fnUntraced(function* (
  url: string,
  start: Todos = [],
  down = false,
) {
  const { server, layer } = backend(start)
  server.down = down
  const scene = yield* Scene.make(RouterView(), {
    url,
    layers: [layer, Router.layer(app)],
  })
  return { scene, server }
})

const list = role("list", { name: "Todos" })
const item = role("listitem").in(list)
const newTodo = label("New todo")
const toggle = (title: string) =>
  role("button", { name: new RegExp(`^Mark ${title} as `) })
const count = text(/items? left$/)

it.effect("no todos: only the new todo field, no list chrome", () =>
  Effect.gen(function* () {
    const { scene } = yield* open("/")
    yield* scene
      .expect(newTodo)
      .toHaveAttribute("placeholder", "What needs to be done?")
    yield* scene.expect(role("button", { name: "Mark all as complete" }))
      .toBeAbsent
    yield* scene.expect(count).toBeAbsent
    yield* scene.expect(role("link", { name: "All" })).toBeAbsent
  }).pipe(Effect.scoped),
)

it.effect(
  "new todo: Enter adds it trimmed at the bottom, clears the field; blank adds nothing",
  () =>
    Effect.gen(function* () {
      const { scene, server } = yield* open("/", [todo("a", "Buy milk")])
      yield* scene.type(newTodo, "  Walk the dog  ")
      yield* scene.press("Enter", newTodo)
      yield* scene.expect(item).toHaveTexts(["○Buy milk", "○Walk the dog"])
      yield* scene.expect(newTodo).toHaveValue("")
      yield* scene.type(newTodo, "   ")
      yield* scene.press("Enter", newTodo)
      yield* scene.expect(item).toHaveTexts(["○Buy milk", "○Walk the dog"])
      expect(server.todos.map((t) => t.title)).toEqual([
        "Buy milk",
        "Walk the dog",
      ])
    }).pipe(Effect.scoped),
)

it.effect(
  "a write shows at once, marked pending, until the server answers",
  () =>
    Effect.gen(function* () {
      const { scene, server } = yield* open("/")
      yield* scene.type(newTodo, "Ship it")
      yield* scene.press("Enter", newTodo, { running: ["todos"] })
      yield* scene.expect(item).toHaveAttribute("class", "todo pending")
      expect(server.todos).toEqual([])
      yield* scene.settle
      yield* scene.expect(item).toHaveAttribute("class", "todo")
      expect(server.todos.map((t) => t.title)).toEqual(["Ship it"])
    }).pipe(Effect.scoped),
)

it.effect("writes made quickly are sent one at a time, in order", () =>
  Effect.gen(function* () {
    const { scene, server } = yield* open("/", [todo("a", "one")])
    yield* scene.click(toggle("one"), { running: ["todos"] })
    yield* scene.click(role("button", { name: "Delete one" }), {
      running: ["todos"],
    })
    yield* scene.type(newTodo, "two", { running: ["todos"] })
    yield* scene.press("Enter", newTodo, { running: ["todos"] })
    // All three show before the first answer.
    yield* scene.expect(item).toHaveTexts(["○two"])
    yield* scene.settle
    expect(server.writes).toEqual(["Toggle", "Remove", "Add"])
    expect(server.todos.map((t) => t.title)).toEqual(["two"])
  }).pipe(Effect.scoped),
)

it.effect(
  "toggle: a todo completes and back; the counter follows, pluralized",
  () =>
    Effect.gen(function* () {
      const { scene } = yield* open("/", [todo("a", "one"), todo("b", "two")])
      yield* scene.expect(count).toHaveText("2 items left")
      yield* scene.click(toggle("one"))
      yield* scene.expect(toggle("one")).toHaveAttribute("aria-pressed", "true")
      yield* scene.expect(item).toHaveTexts(["✔one", "○two"])
      yield* scene.expect(count).toHaveText("1 item left")
      yield* scene.click(toggle("two"))
      yield* scene.expect(count).toHaveText("0 items left")
      yield* scene.click(toggle("one"))
      yield* scene
        .expect(toggle("one"))
        .toHaveAttribute("aria-pressed", "false")
      yield* scene.expect(count).toHaveText("1 item left")
    }).pipe(Effect.scoped),
)

it.effect(
  "toggle all: completes every todo, then none; it follows single toggles",
  () =>
    Effect.gen(function* () {
      const { scene, server } = yield* open("/", [
        todo("a", "one"),
        todo("b", "two", true),
      ])
      const all = role("button", { name: "Mark all as complete" })
      yield* scene.expect(all).toHaveAttribute("aria-pressed", "false")
      yield* scene.click(all)
      yield* scene.expect(count).toHaveText("0 items left")
      yield* scene.expect(all).toHaveAttribute("aria-pressed", "true")
      expect(server.todos.every((t) => t.completed)).toBe(true)
      yield* scene.click(all)
      yield* scene.expect(count).toHaveText("2 items left")
      expect(server.todos.some((t) => t.completed)).toBe(false)
      yield* scene.click(toggle("one"))
      yield* scene.click(toggle("two"))
      yield* scene.expect(all).toHaveAttribute("aria-pressed", "true")
    }).pipe(Effect.scoped),
)

it.effect(
  "edit: a double click edits; Enter saves it trimmed, Escape cancels, blur saves, empty removes",
  () =>
    Effect.gen(function* () {
      const { scene, server } = yield* open("/", [
        todo("a", "one"),
        todo("b", "two"),
      ])
      const field = (title: string) => label(`Edit ${title}`)
      yield* scene.dblclick(text("one").in(list))
      yield* scene.expect(field("one")).toBeFocused
      yield* scene.expect(field("one")).toHaveValue("one")
      // Escape: the change is dropped.
      yield* scene.type(field("one"), "uno")
      yield* scene.press("Escape", field("one"))
      yield* scene.expect(field("one")).toBeAbsent
      yield* scene.expect(item).toHaveTexts(["○one", "○two"])
      // Enter: saved, trimmed.
      yield* scene.dblclick(text("one").in(list))
      yield* scene.type(field("one"), "  uno  ")
      yield* scene.press("Enter", field("one"))
      yield* scene.expect(field("uno")).toBeAbsent
      yield* scene.expect(item).toHaveTexts(["○uno", "○two"])
      // Blur (the focus moves on): saved too.
      yield* scene.dblclick(text("two").in(list))
      yield* scene.type(field("two"), "dos")
      yield* scene.press("Tab", field("two"))
      yield* scene.expect(item).toHaveTexts(["○uno", "○dos"])
      // An empty title removes the todo.
      yield* scene.dblclick(text("dos").in(list))
      yield* scene.type(field("dos"), "   ")
      yield* scene.press("Enter", field("dos"))
      yield* scene.expect(item).toHaveTexts(["○uno"])
      expect(server.todos.map((t) => t.title)).toEqual(["uno"])
    }).pipe(Effect.scoped),
)

it.effect(
  "clear completed: shown only with completed todos, removes them",
  () =>
    Effect.gen(function* () {
      const { scene, server } = yield* open("/", [
        todo("a", "one"),
        todo("b", "two"),
      ])
      const clear = role("button", { name: "Clear completed" })
      yield* scene.expect(clear).toBeAbsent
      yield* scene.click(toggle("two"))
      yield* scene.click(clear)
      yield* scene.expect(item).toHaveTexts(["○one"])
      yield* scene.expect(clear).toBeAbsent
      expect(server.todos.map((t) => t.title)).toEqual(["one"])
    }).pipe(Effect.scoped),
)

it.effect(
  "delete: the × removes a todo; the last one hides the list chrome",
  () =>
    Effect.gen(function* () {
      const { scene } = yield* open("/", [todo("a", "one")])
      yield* scene.click(role("button", { name: "Delete one" }))
      yield* scene.expect(item).toHaveTexts([])
      yield* scene.expect(count).toBeAbsent
      yield* scene.expect(role("link", { name: "All" })).toBeAbsent
    }).pipe(Effect.scoped),
)

it.effect("filters are routes: All, Active, Completed; back works", () =>
  Effect.gen(function* () {
    const { scene } = yield* open("/", [
      todo("a", "one"),
      todo("b", "two", true),
    ])
    const filter = (name: string) => role("link", { name })
    yield* scene.expect(filter("All")).toHaveAttribute("data-status", "active")
    yield* scene.click(role("link", { name: "Active" }))
    yield* scene.expectUrl("/?show=active")
    yield* scene
      .expect(filter("Active"))
      .toHaveAttribute("data-status", "active")
    yield* scene.expect(filter("All")).toHaveAttribute("data-status", null)
    yield* scene.expect(item).toHaveTexts(["○one"])
    yield* scene.click(role("link", { name: "Completed" }))
    yield* scene.expectUrl("/?show=completed")
    yield* scene.expect(item).toHaveTexts(["✔two"])
    // Completing a todo in Active makes it leave the list.
    yield* scene.navigate("/?show=active")
    yield* scene.click(toggle("one"))
    yield* scene.expect(item).toHaveTexts([])
    yield* scene.expect(count).toHaveText("0 items left")
    yield* scene.click(role("link", { name: "All" }))
    yield* scene.expectUrl("/")
    yield* scene.expect(item).toHaveTexts(["✔one", "✔two"])
    yield* scene.run(Router.use((router) => router.back))
    yield* scene.expectUrl("/?show=active")
    yield* scene.expect(item).toHaveTexts([])
  }).pipe(Effect.scoped),
)

it.effect(
  "the filter in the URL decides what the first page shows; a bad one is All",
  () =>
    Effect.gen(function* () {
      const { scene } = yield* open("/?show=completed", [
        todo("a", "one"),
        todo("b", "two", true),
      ])
      yield* scene.expect(item).toHaveTexts(["✔two"])
      yield* scene.navigate("/?show=nonsense")
      yield* scene.expect(item).toHaveTexts(["○one", "✔two"])
    }).pipe(Effect.scoped),
)

it.effect(
  "persistence: what the server stored is what the next visit shows",
  () =>
    Effect.gen(function* () {
      const first = yield* open("/")
      yield* first.scene.type(newTodo, "kept")
      yield* first.scene.press("Enter", newTodo)
      yield* first.scene.click(toggle("kept"))
      const stored = first.server.todos
      const next = yield* open("/", stored)
      yield* next.scene.expect(item).toHaveTexts(["✔kept"])
    }).pipe(Effect.scoped),
)

it.effect("a list that fails to load says why; Retry loads it", () =>
  Effect.gen(function* () {
    const { scene, server } = yield* open("/", [todo("a", "one")], true)
    yield* scene
      .expect(text(/^The todos could not be loaded/).in(role("alert")))
      .toHaveText("The todos could not be loaded: disk full")
    server.down = false
    yield* scene.click(role("button", { name: "Retry" }))
    yield* scene.expect(item).toHaveTexts(["○one"])
  }).pipe(Effect.scoped),
)

it.effect("a refused write disappears and the user is told", () =>
  Effect.gen(function* () {
    const { scene, server } = yield* open("/", [todo("a", "one")])
    yield* scene.type(newTodo, "please refuse this")
    yield* scene.press("Enter", newTodo, { running: ["todos"] })
    yield* scene.expect(item).toHaveTexts(["○one", "○please refuse this"])
    yield* scene.settle
    yield* scene.expect(item).toHaveTexts(["○one"])
    yield* scene.expect(role("alert")).toHaveText("The server refused it.")
    expect(server.todos.map((t) => t.title)).toEqual(["one"])
    // The next write clears the message.
    yield* scene.click(toggle("one"))
    yield* scene.expect(role("alert")).toBeAbsent
  }).pipe(Effect.scoped),
)

it.effect(
  "another page's write reaches this one: its key reloads the list",
  () =>
    Effect.gen(function* () {
      const { scene, server } = yield* open("/", [todo("a", "one")])
      server.todos = [...server.todos, todo("b", "from elsewhere")]
      yield* scene.run(Reactivity.invalidate([key("todos")]))
      yield* scene.settle
      yield* scene.expect(item).toHaveTexts(["○one", "○from elsewhere"])
      yield* scene.expect(count).toHaveText("2 items left")
    }).pipe(Effect.scoped),
)
