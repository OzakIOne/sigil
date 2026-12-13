// Reading a computed value a `withComputed` machine does not declare (TS2339).
import { Effect } from "effect"
import { Event, Machine, State } from "effect-machine"
import { useMachine, withComputed } from "sigil/machine"

const LampState = State({ Off: {}, On: {} })
const LampEvent = Event({ Switch: {} })
const lamp = withComputed(
  Machine.make({ state: LampState, event: LampEvent, initial: LampState.Off }),
  { lit: (state) => state._tag === "On" },
)

export const start = Effect.map(useMachine(lamp), (handle) =>
  handle.computed.dim(),
)
