import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { h, hydrate } from "sigil/dom"
import { signal } from "sigil/signal"
import { renderToString, renderTree, textOf } from "sigil/tree"

const Card = (title: string) =>
  h.article({ class: "card" }, h.h2(title), h.p("Same view, any host."))

it.effect("one view renders to a string", () =>
  Effect.gen(function* () {
    expect(yield* renderToString(Card("Hosts"))).toBe(
      '<article class="card"><h2>Hosts</h2><p>Same view, any host.</p></article>',
    )
  }),
)

it.effect("and stays reactive in an in-memory tree", () =>
  Effect.gen(function* () {
    const title = signal("first")
    const root = yield* renderTree(h.h1(title))

    title.set("second")

    expect(textOf(root)).toBe("second")
  }).pipe(Effect.scoped),
)

it.effect("the browser adopts the server's HTML", () =>
  Effect.gen(function* () {
    const count = signal(0)
    const Counter = () =>
      h.button({ onClick: () => count.update((n) => n + 1) }, "Clicked ", count)

    const app = document.createElement("div")
    app.innerHTML = yield* renderToString(Counter()) // on the server
    const button = app.querySelector("button")!
    yield* hydrate(Counter(), app) // in the browser

    button.click()
    expect(app.querySelector("button")).toBe(button)
    expect(button.textContent).toBe("Clicked 1")
  }).pipe(Effect.scoped),
)
