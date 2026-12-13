// A machine without a name: the event log, the replay and WebMCP name its actors by it (TS2741).
import { Event, Machine, State } from "sigil/machine"

const LampState = State({ Off: {}, On: {} })
const LampEvent = Event({ Switch: {} })

export const lamp = Machine.make({
  state: LampState,
  event: LampEvent,
  initial: LampState.Off,
})
