// Reading a computed value the machine does not declare: `handle.computed` has only the declared ones (TS2339).
import { Effect, Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"

const field = valueMachine({
  schema: Schema.String,
  initial: "",
  events: { Typed: { name: Schema.String } },
  on: { Typed: (_, { name }) => name },
  computed: { canSubmit: (name) => name.length > 0 },
})

export const start = Effect.map(useMachine(field), (handle) =>
  handle.computed.canSave(),
)
