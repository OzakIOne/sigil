// Describing a tool for an event the machine does not have: `tools.events` names only its events (TS2769).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Add: { by: Schema.Number } },
  on: { Add: (count, { by }) => count + by },
})

export const start = useMachine(counter, {
  tools: { events: { Ad: "Adds to the count." } },
}).pipe(Effect.asVoid)
