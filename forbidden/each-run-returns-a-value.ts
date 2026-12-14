// A `.each` run returns something that is not one of the machine's events: what it returns is sent (TS2769).
import { Effect, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"

const QueueState = State({ Sending: { writes: Schema.Array(Schema.String) } })
const QueueEvent = Event({ Sent: { id: Schema.String } })

export const queue = Machine.make({
  name: "queue",
  state: QueueState,
  event: QueueEvent,
  initial: QueueState.Sending({ writes: [] }),
}).each(QueueState.Sending, {
  items: (state) => state.writes.slice(0, 1),
  key: (id) => id,
  run: ({ item }) => Effect.succeed(item.length),
})
