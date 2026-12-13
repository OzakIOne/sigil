import { Effect, Schema } from "effect"
import { component, h, render } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"

const counter = valueMachine({
  value: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  update: (count) => count + 1,
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send(counter.events.Increment) },
      "clicked ",
      handle.select((s) => s.value),
    )
  }),
)

render(Counter(), document.getElementById("app")!).pipe(
  Effect.andThen(Effect.never),
  Effect.scoped,
  Effect.runFork,
)
