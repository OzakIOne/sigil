// A value machine declares an event that `on` does not handle: `on` names every declared event (TS2769).
import { Schema } from "effect"
import { valueMachine } from "sigil/machine"

export const title = valueMachine({
  name: "title",
  schema: Schema.String,
  initial: "",
  events: { Typed: { title: Schema.String }, Clear: {} },
  on: { Typed: (_, { title }) => title },
})
