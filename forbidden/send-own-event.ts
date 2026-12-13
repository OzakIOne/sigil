// Sending a value machine's own event: tags starting with `$` get no sender (TS2339).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const save = valueMachine({
  value: Schema.String,
  initial: "",
  run: (title) => Effect.succeed(title.length),
})

export const start = Effect.gen(function* () {
  const form = yield* useMachine(save)
  form.send.$run({ arg: undefined })
})
