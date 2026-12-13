import { Schema } from "effect"
import { Event } from "effect-machine"
import { valueMachine } from "sigil/machine"

export const ClicksEvent = Event({ Click: {}, Reset: {} })

/** The counter: React runs it with useMachine, and only its events change it. */
export const clicksMachine = valueMachine({
  value: Schema.Number,
  initial: 0,
  event: ClicksEvent,
  update: (clicks, event) => (event._tag === "Click" ? clicks + 1 : 0),
})
