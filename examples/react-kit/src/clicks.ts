import { Schema } from "effect"
import { valueMachine } from "sigil/machine"

/** The counter: React runs it with useMachine, and only its events change it. */
export const clicksMachine = valueMachine({
  value: Schema.Number,
  initial: 0,
  events: { Click: {}, Clear: {} },
  update: (clicks, event) => (event._tag === "Click" ? clicks + 1 : 0),
})
