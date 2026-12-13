import { it } from "@effect/vitest"
import { Context, Effect, Layer, Schema } from "effect"
import { expect } from "vitest"
import { h } from "sigil/dom"
import { component, For } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { Outlet, Route, Router, RouterView } from "sigil/router"
import { check, label, role, Scene, text } from "sigil/test"

// A small app: a list of todos from a service, and a form that adds one.
class Todos extends Context.Service<
  Todos,
  {
    readonly list: Effect.Effect<ReadonlyArray<string>>
    readonly add: (title: string) => Effect.Effect<string>
  }
>()("guide/Todos") {
  static readonly layer = Layer.sync(Todos, () => {
    const todos = ["Write the guide"]
    return Todos.of({
      list: Effect.as(Effect.sleep("300 millis"), todos),
      add: (title) =>
        Effect.sleep("1 second").pipe(
          Effect.andThen(Effect.sync(() => todos.push(title))),
          Effect.as(title),
        ),
    })
  })
}

const rootRoute = Route.root()
const todosRoute = Route.make(rootRoute, {
  path: "/",
  loader: () => Todos.use((todos) => todos.list),
})
const aboutRoute = Route.make(rootRoute, { path: "about" })

const adding = valueMachine({
  name: "add-todo",
  schema: Schema.String,
  initial: "",
  events: { Typed: { title: Schema.String } },
  on: { Typed: (_, { title }) => title },
  task: {
    success: Schema.String,
    run: ({ value }) => Todos.use((todos) => todos.add(value)),
  },
})

const AddTodo = component(() =>
  Effect.gen(function* () {
    const form = yield* useMachine(adding)
    return h.div(
      h.label({ for: "title" }, "Title"),
      h.input({
        id: "title",
        value: form.value,
        onInput: (event) =>
          form.send.Typed({ title: (event.target as HTMLInputElement).value }),
      }),
      h.button({ disabled: form.running, onClick: () => form.run() }, () =>
        form.running() ? "Adding…" : "Add",
      ),
      h.p(() => (form.result() === undefined ? "" : `Added ${form.result()}`)),
    )
  }),
)

const pages = [
  Route.page(rootRoute, () => h.main(Outlet())),
  Route.page(todosRoute, (match) =>
    h.section(
      h.h1("Todos"),
      h.ul(For({ each: match.data, children: (title) => h.li(title) })),
      AddTodo(),
    ),
  ),
  Route.page(aboutRoute, () => h.p("About these todos")),
]

it.effect("a user adds a todo", () =>
  Effect.gen(function* () {
    const scene = yield* Scene.make(RouterView(), {
      url: "/",
      layers: [Todos.layer, Router.layer({ root: rootRoute, pages })],
    })
    yield* scene.expect(role("listitem")).toHaveText("Write the guide")
    yield* scene.type(label("Title"), "Test it")
    yield* scene.click(role("button", { name: "Add" }))
    yield* scene.expect(text(/^Added/)).toHaveText("Added Test it")
  }).pipe(Effect.scoped),
)

it.effect("the button is disabled while the todo is added", () =>
  Effect.gen(function* () {
    const scene = yield* Scene.make(RouterView(), {
      layers: [Todos.layer, Router.layer({ root: rootRoute, pages })],
    })
    yield* scene.click(role("button", { name: "Add" }), {
      running: ["add-todo"],
    })
    yield* scene.expect(role("button", { name: "Adding…" })).toBeDisabled
    yield* scene.settle
    yield* scene.expect(role("button", { name: "Add" })).toBeEnabled
  }).pipe(Effect.scoped),
)

it.effect("the old page stays while the list loads", () =>
  Effect.gen(function* () {
    const scene = yield* Scene.make(RouterView(), {
      url: "/about",
      layers: [Todos.layer, Router.layer({ root: rootRoute, pages })],
    })
    yield* scene.navigate("/", { until: "pending" })
    yield* scene.expect(text("About these todos")).toBeVisible
    yield* scene.settle
    yield* scene.expect(text("About these todos")).toBeAbsent
    yield* scene.expect(role("listitem")).toHaveText("Write the guide")
  }).pipe(Effect.scoped),
)

it.effect("typing a character reruns only the form", () =>
  Effect.gen(function* () {
    const scene = yield* Scene.make(RouterView(), {
      layers: [Todos.layer, Router.layer({ root: rootRoute, pages })],
    })
    const step = yield* scene.type(label("Title"), "a")
    // The field's value is a property: the DOM tree does not change.
    expect(step.writes).toBe(0)
    // A budget: the form's bindings rerun, not the list or the page.
    expect(step.computations).toBeLessThanOrEqual(4)
  }).pipe(Effect.scoped),
)

it.effect("the server renders the list under the TestClock", () =>
  Effect.gen(function* () {
    const page = yield* Scene.renderPage(
      "/",
      { root: rootRoute, pages },
      { layers: [Todos.layer] },
    )
    expect(page.status).toBe(200)
    expect(page.html).toContain("<li>Write the guide</li>")
  }),
)

it.effect("a defect fails the step that caused it", () =>
  Effect.gen(function* () {
    const Broken = component(() =>
      h.button(
        {
          onClick: () => {
            throw new Error("boom")
          },
        },
        "Break",
      ),
    )
    const scene = yield* Scene.make(Broken())
    const error = yield* Effect.flip(scene.click(role("button")))
    expect(error.message).toContain("boom")
    yield* scene.click(role("button")).pipe(scene.expectFailure("boom"))
  }).pipe(Effect.scoped),
)

// A property check: the stock never goes below zero, whatever the user does.
const stock = valueMachine({
  name: "stock",
  schema: Schema.Number,
  initial: 0,
  events: { Receive: { count: Schema.Int }, Sell: {} },
  on: {
    Receive: (n, { count }) => n + Math.max(0, count),
    Sell: (n) => Math.max(0, n - 1),
  },
})

it.effect("the stock never goes below zero", () =>
  check(stock, (state) => state.value >= 0, { runs: 200 }),
)
