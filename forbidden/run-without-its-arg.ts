// Calling `run()` on a value machine whose `run` takes an `arg`: the argument is required (TS2554).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const login = valueMachine({
  value: Schema.String,
  initial: "",
  arg: Schema.String,
  run: (name, redirect) => Effect.succeed(`${name} → ${redirect}`),
})

export const submit = Effect.gen(function* () {
  const form = yield* useMachine(login)
  form.run()
})
