// @effect-diagnostics-next-line nodeBuiltinImport:off -- NodeHttpServer takes a Node server
import { createServer } from "node:http"
import { NodeHttpClient, NodeHttpServer } from "@effect/platform-node"
import { it } from "@effect/vitest"
import { Context, Effect, Layer, PubSub, Schema, Stream } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { Socket } from "effect/socket"
import { expect } from "vitest"
import { h, render } from "sigil/dom"
import { component, For } from "sigil/render"
import { EventLog } from "sigil/log"
import { Actor, Event, Machine, State, useMachine } from "sigil/machine"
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
  name: "room",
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
    const handle = yield* useMachine(room)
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

// Who has an email: the app asks, the outside answers with the id it was asked with.
const directory = Port.make({
  name: "directory",
  incoming: Schema.TaggedStruct("Found", {
    id: Schema.String,
    name: Schema.String,
  }),
  outgoing: Schema.TaggedStruct("Find", {
    id: Schema.String,
    email: Schema.String,
  }),
})

const InviteState = State({
  Idle: { name: Schema.NullOr(Schema.String) },
  Finding: { id: Schema.String, email: Schema.String },
})
const InviteEvent = Event({
  Find: { id: Schema.String, email: Schema.String },
  Found: { name: Schema.String },
  Unknown: {},
})

const invite = Machine.make({
  name: "invite",
  state: InviteState,
  event: InviteEvent,
  initial: InviteState.Idle({ name: null }),
})
  .on(InviteState.Idle, InviteEvent.Find, ({ event }) =>
    InviteState.Finding(event),
  )
  // Asking is a task: it sends, then waits for the answer to this message.
  .task(
    InviteState.Finding,
    ({ state }) =>
      directory.request(
        { _tag: "Find", id: state.id, email: state.email },
        {
          // The answer: the message that carries the id it was sent with.
          reply: (message) =>
            message.id === state.id ? message.name : undefined,
          timeout: "5 seconds",
        },
      ),
    {
      onSuccess: (name) => InviteEvent.Found({ name }),
      // No answer in time: a PortTimeout.
      onFailure: () => InviteEvent.Unknown,
    },
  )
  .on(InviteState.Finding, InviteEvent.Found, ({ event }) =>
    InviteState.Idle({ name: event.name }),
  )
  .on(InviteState.Finding, InviteEvent.Unknown, () =>
    InviteState.Idle({ name: null }),
  )

it.effect("a task asks through a port and gets its answer", () => {
  const app = Port.app(directory)
  app.ports.directory.subscribe(({ id }) =>
    app.ports.directory.send({ _tag: "Found", id, name: "Ada" }),
  )
  return Effect.gen(function* () {
    const handle = yield* Actor.make(invite)
    handle.send.Find({ id: "f1", email: "ada@example.com" })
    const done = yield* handle.until((state) => state._tag === "Idle")
    expect(done).toEqual(InviteState.Idle({ name: "Ada" }))
  }).pipe(Effect.scoped, Effect.provide(app.layer))
})

it("connects a port to a WebSocket in Effect land", () => {
  const socket = Port.layerSocket(chat).pipe(
    Layer.provide(Socket.layerWebSocket("wss://chat.example.com/room")),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
  )
  expect(Layer.isLayer(socket)).toBe(true)
})

// Shared by the server and the app: what the server pushes.
const prices = Port.make({
  name: "prices",
  incoming: Schema.Struct({ symbol: Schema.String, price: Schema.Number }),
})

const TickerState = State({
  Paused: {},
  Watching: { price: Schema.NullOr(Schema.Number), link: Port.Status },
})
const TickerEvent = Event({
  Watch: {},
  Pause: {},
  Priced: { price: Schema.Number },
  Link: { status: Port.Status },
})

const ticker = Machine.make({
  name: "ticker",
  state: TickerState,
  event: TickerEvent,
  initial: TickerState.Paused,
})
  .on(TickerState.Paused, TickerEvent.Watch, () =>
    TickerState.Watching({ price: null, link: "Connecting" }),
  )
  .on(TickerState.Watching, TickerEvent.Pause, () => TickerState.Paused)
  // Watching listens: the connection is open while it lasts.
  .spawn(TickerState.Watching, ({ self }) =>
    prices.listen(self, (quote) => TickerEvent.Priced({ price: quote.price })),
  )
  // Where the connection is, as state: Connecting, Open, Reconnecting.
  .spawn(TickerState.Watching, ({ self }) =>
    prices.status(self, (status) => TickerEvent.Link({ status })),
  )
  .on(TickerState.Watching, TickerEvent.Priced, ({ state, event }) =>
    TickerState.Watching({ ...state, price: event.price }),
  )
  .on(TickerState.Watching, TickerEvent.Link, ({ state, event }) =>
    TickerState.Watching({ ...state, link: event.status }),
  )

it.live("a port over server-sent events: one declaration, both sides", () =>
  Effect.gen(function* () {
    const quotes = yield* PubSub.unbounded<typeof prices.incoming.Type>()

    // The server: GET /prices is a text/event-stream, each message encoded with `incoming`.
    const routes = Port.serve(prices, {
      path: "/prices",
      events: () => Stream.fromPubSub(quotes),
    })

    const server = yield* Layer.build(
      HttpRouter.serve(routes, {
        disableLogger: true,
        disableListenLog: true,
      }).pipe(
        Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0 })),
      ),
    )
    const origin = HttpServer.formatAddress(
      Context.get(server, HttpServer.HttpServer).address,
    )

    // The app: the same port, connected to those events.
    const app = Port.layerEventSource(prices, `${origin}/prices`).pipe(
      Layer.provide(NodeHttpClient.layerNodeHttp),
      Layer.provideMerge(Layer.fresh(Replay.layer)),
      Layer.provideMerge(EventLog.layer()),
    )

    yield* Effect.gen(function* () {
      const handle = yield* Actor.make(ticker)
      handle.send.Watch()
      const watching = () => {
        const state = handle.state()
        return state._tag === "Watching" ? state : undefined
      }
      while (watching()?.link !== "Open") yield* Effect.sleep(5)
      yield* PubSub.publish(quotes, { symbol: "EFCT", price: 101.5 })
      while (watching()?.price === null) yield* Effect.sleep(5)
      expect(watching()).toEqual(
        TickerState.Watching({ price: 101.5, link: "Open" }),
      )
    }).pipe(Effect.scoped, Effect.provide(app))
  }).pipe(Effect.scoped),
)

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
