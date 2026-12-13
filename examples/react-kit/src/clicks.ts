import { Schema } from "effect"
import { valueMachine } from "sigil/machine"

/** The counter: React runs it with useMachine, and only its events change it. */
export const clicksMachine = valueMachine({
  name: "clicks",
  schema: Schema.Number,
  initial: 0,
  events: { Click: {}, Clear: {} },
  on: { Click: (clicks) => clicks + 1, Clear: () => 0 },
})
