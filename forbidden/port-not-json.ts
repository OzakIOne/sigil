// A port whose messages do not encode to JSON: both Schemas must encode to JSON values, the form messages travel and are recorded in (TS2322).
import { Schema } from "effect"
import { Port } from "sigil/port"

export const clock = Port.make({
  name: "clock",
  incoming: Schema.Date,
  outgoing: Schema.String,
})
