import { Effect, Option, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Port, type PortHandle } from "sigil/port"
import { Session } from "./Session.ts"

/**
 * The chat: one port to the outside, few messages, each a tagged union. What
 * comes in is someone else's line or arrival; what goes out is this user's
 * line. The app owns the room's state; the outside only carries messages
 * (`main.tsx` carries them between the app's tabs).
 */
export const ChatIn = Schema.Union([
  Schema.TaggedStruct("Said", { from: Schema.String, text: Schema.String }),
  Schema.TaggedStruct("Joined", { who: Schema.String }),
])
export const ChatOut = Schema.TaggedStruct("Say", {
  from: Schema.String,
  text: Schema.String,
})

export const chat = Port.make({
  name: "chat",
  incoming: ChatIn,
  outgoing: ChatOut,
})

const Line = Schema.Struct({ id: Schema.Number, text: Schema.String })
const Lines = Schema.Array(Line)

export const RoomState = State({
  Room: { lines: Lines },
  Sending: { lines: Lines, text: Schema.String },
})
export const RoomEvent = Event({
  Heard: { text: Schema.String },
  Say: { text: Schema.String },
  Sent: { from: Schema.String },
})

const append = (lines: typeof Lines.Type, text: string) => [
  ...lines,
  { id: lines.length, text },
]

/**
 * The room: both states listen to the port, so a line that comes in while
 * this user's line is on its way is kept. Saying is `Sending`'s task: it
 * sends through the port, signed with the session's user.
 */
export const room = Machine.make({
  name: "chat",
  state: RoomState,
  event: RoomEvent,
  initial: RoomState.Room({ lines: [] }),
})
  .spawn([RoomState.Room, RoomState.Sending], ({ self }) =>
    chat.listen(self, (message) =>
      RoomEvent.Heard({
        text:
          message._tag === "Said"
            ? `${message.from}: ${message.text}`
            : `${message.who} joined`,
      }),
    ),
  )
  .on(
    [RoomState.Room, RoomState.Sending],
    RoomEvent.Heard,
    ({ state, event }) =>
      state._tag === "Room"
        ? RoomState.Room({ lines: append(state.lines, event.text) })
        : RoomState.Sending({
            ...state,
            lines: append(state.lines, event.text),
          }),
  )
  .on(RoomState.Room, RoomEvent.Say, ({ state, event }) =>
    event.text.trim() === ""
      ? state
      : RoomState.Sending({ lines: state.lines, text: event.text }),
  )
  .task(
    RoomState.Sending,
    Effect.fnUntraced(function* ({ state }) {
      const from = Option.getOrElse((yield* Session).user(), () => "guest")
      yield* chat.send({ _tag: "Say", from, text: state.text })
      return from
    }),
    { onSuccess: (from) => RoomEvent.Sent({ from }) },
  )
  .on(RoomState.Sending, RoomEvent.Sent, ({ state, event }) =>
    RoomState.Room({
      lines: append(state.lines, `${event.from}: ${state.text}`),
    }),
  )

/** What crosses between tabs: the encoded messages of the chat port. */
interface Tabs {
  postMessage: (message: unknown) => void
  addEventListener: (
    type: "message",
    listener: (event: { readonly data: unknown }) => void,
  ) => void
  removeEventListener: (
    type: "message",
    listener: (event: { readonly data: unknown }) => void,
  ) => void
}

/**
 * JS land: carries the chat between the app's tabs over a
 * `BroadcastChannel`. A line said in one tab comes in, in the others, as
 * `Said`; a tab says it joined when it connects. Returns the disconnect.
 */
export const acrossTabs = (
  port: PortHandle<typeof ChatIn.Encoded, typeof ChatOut.Encoded>,
  tabs: Tabs,
  who: string,
) => {
  const unsubscribe = port.subscribe((message) =>
    tabs.postMessage({ _tag: "Said", from: message.from, text: message.text }),
  )
  const receive = (event: { readonly data: unknown }) => {
    // Untrusted: the port decodes it, and reports what its Schema rejects.
    port.send(event.data as typeof ChatIn.Encoded)
  }
  tabs.addEventListener("message", receive)
  tabs.postMessage({ _tag: "Joined", who })
  return () => {
    unsubscribe()
    tabs.removeEventListener("message", receive)
  }
}
