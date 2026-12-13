// Sending an event with fields of the wrong type: each sender is typed by its event's Schema (TS2322).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const name = valueMachine({
  value: Schema.String,
  initial: "",
  on: (fields) => ({
    Typed: fields({ name: Schema.String }, (_, { name }) => name),
  }),
})

export const typed = Effect.gen(function* () {
  const form = yield* useMachine(name)
  form.send.Typed({ name: 1 })
})
