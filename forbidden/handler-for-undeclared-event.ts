// A value machine's `on` handles an event that `events` does not declare (TS2769).
import { Schema } from "effect"
import { valueMachine } from "sigil/machine"

export const title = valueMachine({
  name: "title",
  schema: Schema.String,
  initial: "",
  events: { Typed: { title: Schema.String } },
  on: {
    Typed: (_, { title }) => title,
    Clear: () => "",
  },
})
