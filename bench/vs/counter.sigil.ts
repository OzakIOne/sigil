import { Effect, Schema } from "effect"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"

const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  on: { Increment: (count) => count + 1 },
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send.Increment() },
      "clicked ",
      handle.value,
    )
  }),
)

render(Counter(), document.getElementById("app")!).pipe(
  Effect.andThen(Effect.never),
  Effect.scoped,
  Effect.runFork,
)
