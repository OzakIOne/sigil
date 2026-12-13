// Sending an event with fields of the wrong type: each sender is typed by its event's Schema (TS2322).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const name = valueMachine({
  name: "name",
  schema: Schema.String,
  initial: "",
  events: { Typed: { name: Schema.String } },
  on: { Typed: (_, { name }) => name },
})

export const typed = Effect.gen(function* () {
  const form = yield* useMachine(name)
  form.send.Typed({ name: 1 })
})
