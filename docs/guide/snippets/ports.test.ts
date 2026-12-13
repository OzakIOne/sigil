import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { Socket } from "effect/socket"
import { expect } from "vitest"
import { component, For, h, render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { useMachine } from "sigil/machine"
import { Port } from "sigil/port"
import { Replay } from "sigil/replay"

const chat = Port.make({
  name: "chat",
  incoming: Schema.Union([
    Schema.TaggedStruct("Said", { from: Schema.String, text: Schema.String }),
    Schema.TaggedStruct("Joined", { who: Schema.String }),
  ]),
  outgoing: Schema.TaggedStruct("Say", { text: Schema.String }),
})

const RoomState = State({
  Room: { lines: Schema.Array(Schema.String) },
  Sending: { lines: Schema.Array(Schema.String), text: Schema.String },
})
const RoomEvent = Event({
  Heard: { line: Schema.String },
  Say: { text: Schema.String },
  Sent: {},
})

const room = Machine.make({
  state: RoomState,
  event: RoomEvent,
  initial: RoomState.Room({ lines: [] }),
})
  // Both states listen: leaving them stops listening.
  .spawn([RoomState.Room, RoomState.Sending], ({ self }) =>
    chat.listen(self, (message) =>
      RoomEvent.Heard({
        line:
          message._tag === "Said"
            ? `${message.from}: ${message.text}`
            : `${message.who} joined`,
      }),
    ),
  )
  .on(RoomState.Room, RoomEvent.Heard, ({ state, event }) =>
    RoomState.Room({ lines: [...state.lines, event.line] }),
  )
  .on(RoomState.Sending, RoomEvent.Heard, ({ state, event }) =>
    RoomState.Sending({ ...state, lines: [...state.lines, event.line] }),
  )
  .on(RoomState.Room, RoomEvent.Say, ({ state, event }) =>
    RoomState.Sending({ lines: state.lines, text: event.text }),
  )
  // Sending is work the user causes: a task.
  .task(
    RoomState.Sending,
    ({ state }) => chat.send({ _tag: "Say", text: state.text }),
    { onSuccess: () => RoomEvent.Sent },
  )
  .on(RoomState.Sending, RoomEvent.Sent, ({ state }) =>
    RoomState.Room({ lines: [...state.lines, `me: ${state.text}`] }),
  )

const Room = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(room, { name: "room" })
    return h.section(
      h.ul(
        For({
          each: handle.select((state) => state.lines),
          children: (line: string) => h.li(line),
        }),
      ),
      h.button({ onClick: () => handle.send.Say({ text: "hello" }) }, "Say"),
    )
  }),
)

it.live("JS land talks to the app through its port", () => {
  const container = document.createElement("div")
  const out: Array<unknown> = []

  const app = Port.app(chat)
  app.ports.chat.subscribe((message) => out.push(message))
  // The port records in the event log and waits while the replay travels.
  const ports = app.layer.pipe(
    Layer.provideMerge(Layer.fresh(Replay.layer)),
    Layer.provideMerge(EventLog.layer()),
  )

  return Effect.gen(function* () {
    yield* render(Room(), container)
    app.ports.chat.send({ _tag: "Said", from: "ada", text: "hi" })
    expect(container.textContent).toContain("ada: hi")
    expect(app.ports.chat.send({ _tag: "Said", from: "ada" } as never)).toBe(
      false,
    )
    container.querySelector("button")!.click()
    yield* Effect.sleep(10)
    expect(out).toEqual([{ _tag: "Say", text: "hello" }])
  }).pipe(Effect.scoped, Effect.provide(ports))
})

it("connects a port to a WebSocket in Effect land", () => {
  const socket = Port.layerSocket(chat).pipe(
    Layer.provide(Socket.layerWebSocket("wss://chat.example.com/room")),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
  )
  expect(Layer.isLayer(socket)).toBe(true)
})

const Flags = Schema.Struct({
  user: Schema.String,
  theme: Schema.Literals(["light", "dark"]),
})

const Greeting = component((flags: typeof Flags.Type) =>
  h.p(`Hello ${flags.user}`),
)

it.effect("decodes flags once, where the app starts", () =>
  Effect.gen(function* () {
    // What the page gives the app, as untrusted data.
    const given: unknown = { user: "ada", theme: "dark" }
    const flags = yield* Schema.decodeUnknownEffect(Flags)(given)
    const container = document.createElement("div")
    yield* render(Greeting(flags), container)
    expect(container.textContent).toBe("Hello ada")
  }).pipe(Effect.scoped),
)
