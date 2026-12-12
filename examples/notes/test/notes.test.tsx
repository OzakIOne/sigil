import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import { Notes } from "../src/Notes.ts"
import { pages, rootRoute } from "../src/routes.tsx"
import { Session } from "../src/Session.ts"

const app = (url: string) =>
  Layer.mergeAll(Notes.layer, Session.layer, History.layerMemory(url)).pipe(
    Layer.provideMerge(Reactivity.layer),
  )

const mountApp = Effect.gen(function* () {
  const container = document.createElement("div")
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  const router = yield* Router.make({ root: rootRoute, pages })
  yield* render(RouterView(), container).pipe(
    Effect.provideService(Router, router),
  )
  yield* router.settled
  return { container, router }
})

/** Waits until `f` holds, as a user would. */
const until = (f: () => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 200 && !f(); i++) yield* Effect.sleep(10)
    expect(f()).toBe(true)
  })

const button = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.startsWith(text),
  )!

it.live("Add note twice quickly adds one note", () =>
  Effect.gen(function* () {
    const { container } = yield* mountApp
    const items = () => container.querySelectorAll("aside li")
    yield* until(() => items().length === 3)
    const add = button(container, "Add note")
    add.click()
    add.click()
    expect(add.textContent).toBe("Adding…")
    expect(add.disabled).toBe(true)
    yield* until(() => add.textContent === "Add note")
    yield* until(() => items().length === 4)
    yield* Effect.sleep(400)
    expect([...items()].map((li) => li.textContent)).toEqual([
      "Signals",
      "Statecharts",
      "Routing",
      "Note 4",
    ])
  }).pipe(Effect.scoped, Effect.provide(app("/notes"))),
)

it.live("admin redirects to sign in, comes back, and signs out", () =>
  Effect.gen(function* () {
    const { container } = yield* mountApp
    const history = yield* History
    const heading = () => container.querySelector("h1")?.textContent
    yield* until(() => heading() === "Sign in")
    expect(history.location().href).toBe("/login?redirect=%2Fadmin")
    const input = container.querySelector<HTMLInputElement>("main input")!
    input.value = "grace"
    input.dispatchEvent(new Event("input"))
    button(container, "Sign in").click()
    yield* until(() => heading() === "Admin")
    expect(container.querySelector("main p")!.textContent).toContain(
      "Signed in as grace",
    )
    button(container, "Sign out").click()
    yield* until(() => heading() === "Sign in")
    expect((yield* Session).user()._tag).toBe("None")
  }).pipe(Effect.scoped, Effect.provide(app("/admin"))),
)
