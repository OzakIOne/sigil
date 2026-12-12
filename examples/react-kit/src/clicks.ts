import { Schema } from "effect"
import { Event, Machine, State } from "effect-machine"

export const ClicksState = State({ Counting: { clicks: Schema.Number } })
export const ClicksEvent = Event({ Click: {}, Reset: {} })

/** The counter: React runs it with useMachine, and only its events change it. */
export const clicksMachine = Machine.make({
  state: ClicksState,
  event: ClicksEvent,
  initial: ClicksState.Counting({ clicks: 0 }),
})
  .on(ClicksState.Counting, ClicksEvent.Click, ({ state }) =>
    ClicksState.Counting({ clicks: state.clicks + 1 }),
  )
  .on(ClicksState.Counting, ClicksEvent.Reset, () =>
    ClicksState.Counting({ clicks: 0 }),
  )
