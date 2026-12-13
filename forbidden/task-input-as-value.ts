// A task reads its struct `input` as if it were the value: `input` is the struct, the value is `value` (TS2339).
import { Effect, Schema } from "effect"
import { valueMachine } from "sigil/machine"

export const save = valueMachine({
  name: "save",
  schema: Schema.String,
  initial: "",
  task: {
    input: Schema.Struct({ redirectUri: Schema.String }),
    run: ({ input: title }) => Effect.succeed(title.length),
  },
})
