import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { expect } from "vitest"
import { h, hydrate } from "sigil/dom"
import { component } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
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

const titled = valueMachine({
  name: "titled",
  schema: Schema.String,
  initial: "first",
  events: { Rename: { text: Schema.String } },
  on: { Rename: (_, { text }) => text },
})

it.effect("and stays reactive in an in-memory tree", () =>
  Effect.gen(function* () {
    const title = yield* useMachine(titled)
    const root = yield* renderTree(h.h1(title.value))

    title.send.Rename({ text: "second" })

    expect(textOf(root)).toBe("second")
  }).pipe(Effect.scoped),
)

const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  on: { Increment: (count) => count + 1 },
})

it.effect("the browser adopts the server's HTML", () =>
  Effect.gen(function* () {
    const Counter = component(() =>
      Effect.gen(function* () {
        const handle = yield* useMachine(counter)
        return h.button(
          { onClick: () => handle.send.Increment() },
          "Clicked ",
          handle.value,
        )
      }),
    )

    const app = document.createElement("div")
    app.innerHTML = yield* renderToString(Counter()) // on the server
    const button = app.querySelector("button")!
    yield* hydrate(Counter(), app) // in the browser

    button.click()
    expect(app.querySelector("button")).toBe(button)
    expect(button.textContent).toBe("Clicked 1")
  }).pipe(Effect.scoped),
)
