// Sending a value machine's own event: tags starting with `$` get no sender (TS2339).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const save = valueMachine({
  name: "save",
  schema: Schema.String,
  initial: "",
  task: { run: ({ value }) => Effect.succeed(value.length) },
})

export const start = Effect.gen(function* () {
  const form = yield* useMachine(save)
  form.send.$run({ input: undefined })
})
