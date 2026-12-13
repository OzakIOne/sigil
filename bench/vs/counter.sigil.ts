import { Effect, Schema } from "effect"
import { Event } from "effect-machine"
import { component, h, render } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"

const CounterEvent = Event({ Increment: {} })
const counter = valueMachine({
  value: Schema.Number,
  initial: 0,
  event: CounterEvent,
  update: (count) => count + 1,
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send(CounterEvent.Increment) },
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
