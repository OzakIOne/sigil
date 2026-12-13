// Calling `run()` on a value machine whose task takes an `input`: the input is required (TS2554).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const login = valueMachine({
  name: "login",
  schema: Schema.String,
  initial: "",
  task: {
    input: Schema.Struct({ redirectUri: Schema.String }),
    run: ({ value, input }) =>
      Effect.succeed(`${value} → ${input.redirectUri}`),
  },
})

export const submit = Effect.gen(function* () {
  const form = yield* useMachine(login)
  form.run()
})
