// A machine listens to a port that nothing connects: its `Connected<"chat">` service is missing (SIGIL_MISSING_SERVICE).
import { Effect, Schema } from "effect"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"
import { Event, Machine, State, useMachine } from "sigil/machine"
import { chat } from "./notes.ts"

const RoomState = State({ Room: { last: Schema.String } })
const RoomEvent = Event({ Heard: { text: Schema.String } })
const room = Machine.make({
  name: "room",
  state: RoomState,
  event: RoomEvent,
  initial: RoomState.Room({ last: "" }),
})
  .spawn(RoomState.Room, ({ self }) =>
    chat.listen(self, (message) => RoomEvent.Heard({ text: message.text })),
  )
  .on(RoomState.Room, RoomEvent.Heard, ({ event }) =>
    RoomState.Room({ last: event.text }),
  )

const Room = component(() =>
  Effect.map(useMachine(room), (handle) =>
    h.p(handle.select((state) => state.last)),
  ),
)

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(Room(), el)))
