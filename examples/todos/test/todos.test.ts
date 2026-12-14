import { it } from "@effect/vitest"
import { Context, Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import { backend } from "../src/backend.ts"
import { pages, rootRoute } from "../src/pages.ts"

/** The server's functions, run in place: the list is kept by the backend. */
const server = backend.pipe(Layer.provide(HttpRouter.layer))

/** Types into the new-todo field and presses Enter: its form is submitted. */
const type = (input: HTMLInputElement, value: string) => {
  input.value = value
  input.form!.dispatchEvent(new Event("submit", { cancelable: true }))
}

/** Renders the app in a new container, as a page load does. */
const mountApp = Effect.gen(function* () {
  const container = document.createElement("div")
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  const router = yield* Layer.build(
    Router.layer({ root: rootRoute, pages }),
  ).pipe(Effect.map(Context.get(Router)))
  yield* render(RouterView(), container).pipe(
    Effect.provideService(Router, router),
  )
  yield* router.settled
  return { container, router }
})

const labels = (container: HTMLElement) =>
  [...container.querySelectorAll(".todo-list label")].map((l) => l.textContent)

it.live("adds, completes and filters todos through the URL", () =>
  Effect.gen(function* () {
    const { container, router } = yield* mountApp
    const input = container.querySelector<HTMLInputElement>(".new-todo")!
    type(input, "write docs")
    type(input, "ship adapters")
    expect(container.querySelectorAll(".todo-list li")).toHaveLength(2)
    container
      .querySelector<HTMLButtonElement>(".todo-list li button[aria-pressed]")!
      .click()
    expect(container.querySelector(".todo-count")!.textContent).toBe(
      "1 item left",
    )
    container
      .querySelector<HTMLAnchorElement>("a[href='/?filter=done']")!
      .click()
    yield* router.settled
    expect((yield* History).location().href).toBe("/?filter=done")
    expect(labels(container)).toEqual(["write docs"])
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.merge(server, History.layerMemory("/"))),
  ),
)

it.live(
  "a toggle rewrites its row in place, and a reload shows the saved list",
  () =>
    Effect.gen(function* () {
      const first = yield* Effect.scoped(
        Effect.gen(function* () {
          const { container } = yield* mountApp
          const input = container.querySelector<HTMLInputElement>(".new-todo")!
          type(input, "one")
          type(input, "two")
          type(input, "three")
          type(input, "   ")
          const rows = [...container.querySelectorAll(".todo-list li")]
          expect(rows).toHaveLength(3)
          rows[1]!
            .querySelector<HTMLButtonElement>("button[aria-pressed]")!
            .click()
          // The same row elements: For kept them, the projection rewrote the label's class.
          expect([...container.querySelectorAll(".todo-list li")]).toEqual(rows)
          rows[0]!
            .querySelector<HTMLButtonElement>("button[aria-label^=Delete]")!
            .click()
          expect(labels(container)).toEqual(["two", "three"])
          // The save runs in the machine's spawned fiber.
          yield* Effect.sleep(10)
          return container.querySelector(".todo-count")!.textContent
        }),
      )
      expect(first).toBe("1 item left")
      const { container } = yield* mountApp
      expect(labels(container)).toEqual(["two", "three"])
      expect(
        container
          .querySelector(".todo-list li button[aria-pressed]")!
          .getAttribute("aria-pressed"),
      ).toBe("true")
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.merge(server, History.layerMemory("/"))),
    ),
)
