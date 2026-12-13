import { Effect, Schema } from "effect"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"
import { Event, Machine, State, useMachine } from "sigil/machine"

const CounterState = State({ Counting: { count: Schema.Number } })
const CounterEvent = Event({ Increment: {} })
const counter = Machine.make({
  name: "counter",
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0 }),
}).on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
  CounterState.Counting({ count: state.count + 1 }),
)

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send.Increment() },
      "clicked ",
      handle.select((s) => s.count),
    )
  }),
)

render(Counter(), document.getElementById("app")!).pipe(
  Effect.andThen(Effect.never),
  Effect.scoped,
  Effect.runFork,
)
