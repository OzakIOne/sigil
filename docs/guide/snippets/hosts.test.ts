import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Event } from "effect-machine"
import { expect } from "vitest"
import { component, h, hydrate } from "sigil/dom"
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

const TitleEvent = Event({ Rename: { text: Schema.String } })
const titled = valueMachine({
  value: Schema.String,
  initial: "first",
  event: TitleEvent,
  update: (_, event) => event.text,
})

it.effect("and stays reactive in an in-memory tree", () =>
  Effect.gen(function* () {
    const title = yield* useMachine(titled)
    const root = yield* renderTree(h.h1(title.select((state) => state.value)))

    title.send(TitleEvent.Rename({ text: "second" }))

    expect(textOf(root)).toBe("second")
  }).pipe(Effect.scoped),
)

const CounterEvent = Event({ Increment: {} })
const counter = valueMachine({
  value: Schema.Number,
  initial: 0,
  event: CounterEvent,
  update: (count) => count + 1,
})

it.effect("the browser adopts the server's HTML", () =>
  Effect.gen(function* () {
    const Counter = component(() =>
      Effect.gen(function* () {
        const handle = yield* useMachine(counter)
        return h.button(
          { onClick: () => handle.send(CounterEvent.Increment) },
          "Clicked ",
          handle.select((state) => state.value),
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
