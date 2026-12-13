// Declaring an event named Run (or Succeeded, Failed, Reset): a value machine uses those itself (TS2769).
import { Effect, Schema } from "effect"
import { valueMachine } from "sigil/machine"

export const submit = valueMachine({
  value: Schema.String,
  initial: "",
  events: { Run: { title: Schema.String } },
  run: (title: string) => Effect.succeed(title),
})
