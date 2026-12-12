import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { expect } from "vitest"
import { component, h, hydrate } from "sigil/dom"
import { useMachine } from "sigil/machine"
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

const TitleState = State({ Shown: { text: Schema.String } })
const TitleEvent = Event({ Rename: { text: Schema.String } })
const titled = Machine.make({
  state: TitleState,
  event: TitleEvent,
  initial: TitleState.Shown({ text: "first" }),
}).on(TitleState.Shown, TitleEvent.Rename, ({ event }) =>
  TitleState.Shown({ text: event.text }),
)

it.effect("and stays reactive in an in-memory tree", () =>
  Effect.gen(function* () {
    const title = yield* useMachine(titled)
    const root = yield* renderTree(h.h1(title.select((state) => state.text)))

    title.send(TitleEvent.Rename({ text: "second" }))

    expect(textOf(root)).toBe("second")
  }).pipe(Effect.scoped),
)

const CounterState = State({ Counting: { count: Schema.Number } })
const CounterEvent = Event({ Increment: {} })
const counter = Machine.make({
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0 }),
}).on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
  CounterState.Counting({ count: state.count + 1 }),
)

it.effect("the browser adopts the server's HTML", () =>
  Effect.gen(function* () {
    const Counter = component(() =>
      Effect.gen(function* () {
        const handle = yield* useMachine(counter)
        return h.button(
          { onClick: () => handle.send(CounterEvent.Increment) },
          "Clicked ",
          handle.select((state) => state.count),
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
