import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { History, Route, Router, RouterView } from "sigil/router"
import { rootRoute, todosRoute } from "../src/routes.ts"
import { TodoPage } from "../src/TodoPage.ts"
import { Todos } from "../src/Todos.ts"

const type = (input: HTMLInputElement, value: string) => {
  input.value = value
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
}

it.live("adds, completes and filters todos through the URL", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    document.body.append(container)
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
    const router = yield* Router.make({
      root: rootRoute,
      pages: [Route.page(todosRoute, TodoPage)],
    })
    yield* render(RouterView(), container).pipe(
      Effect.provideService(Router, router),
    )
    yield* router.settled
    const input = container.querySelector<HTMLInputElement>(".new-todo")!
    type(input, "write docs")
    type(input, "ship adapters")
    expect(container.querySelectorAll(".todo-list li")).toHaveLength(2)
    container
      .querySelector<HTMLInputElement>(".todo-list li input[type=checkbox]")!
      .click()
    expect(container.querySelector(".todo-count")!.textContent).toBe(
      "1 item left",
    )
    container
      .querySelector<HTMLAnchorElement>("a[href='/?filter=done']")!
      .click()
    yield* router.settled
    expect((yield* History).location().href).toBe("/?filter=done")
    expect(
      [...container.querySelectorAll(".todo-list label")].map(
        (l) => l.textContent,
      ),
    ).toEqual(["write docs"])
  }).pipe(
    Effect.scoped,
    Effect.provide([
      Todos.layer.pipe(Layer.provideMerge(KeyValueStore.layerMemory)),
      History.layerMemory("/"),
      Reactivity.layer,
    ]),
  ),
)
