# Ports

A **port** is the one typed door between an app and the outside world: a WebSocket, a third-party widget, the
page that embeds the app, `postMessage`, a browser extension. The idea is Elm's: few ports, rich messages, and
the app owns its state; the outside only carries messages.

A port has a name and two Schemas: `incoming`, what the outside sends in, and `outgoing`, what the app sends
out. Both encode to JSON values, the form messages travel and are recorded in. Make each a tagged union, so one
port carries every kind of message of that conversation.

```ts snippets/ports.test.ts
const chat = Port.make({
  name: "chat",
  incoming: Schema.Union([
    Schema.TaggedStruct("Said", { from: Schema.String, text: Schema.String }),
    Schema.TaggedStruct("Joined", { who: Schema.String }),
  ]),
  outgoing: Schema.TaggedStruct("Say", { text: Schema.String }),
})
```

## Inside: machines listen and send

A state listens with `port.listen(self, (message) => event)` in its `.spawn`: each message that comes in,
decoded, becomes an event of the machine, for as long as the state lasts. A message that comes while no state
listens is dropped. Sending is work, so it is a task: `yield* port.send(message)`, encoded with `outgoing`.

```ts snippets/ports.test.ts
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
```

`listen` and `send` need the port's `Connected<"chat">` service. Like any service, it joins the machine's,
then the component's and the view's: an app that renders the room without connecting the port does not
compile (`SIGIL_MISSING_SERVICE`).

## Outside: JS land and Effect land

`Port.app(...ports)` connects ports to plain JavaScript, like an Elm app's `app.ports`: provide its `layer`
to the app, and the page around it holds `ports.<name>`. `subscribe(fn)` gets each message the app sends,
encoded; `send(json)` sends one in and returns `false` when the `incoming` Schema rejects it.

```ts snippets/ports.test.ts
  const app = Port.app(chat)
  app.ports.chat.subscribe((message) => out.push(message))
  // The port records in the event log and waits while the replay travels.
  const ports = app.layer.pipe(
    Layer.provideMerge(Layer.fresh(Replay.layer)),
    Layer.provideMerge(EventLog.layer()),
  )
```

In Effect land, `Port.layerSocket(port)` connects a port to the current `Socket`: each text frame that comes
in is JSON decoded with `incoming`, each message sent goes out as one JSON text frame.

```ts snippets/ports.test.ts
  const socket = Port.layerSocket(chat).pipe(
    Layer.provide(Socket.layerWebSocket("wss://chat.example.com/room")),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
  )
```

## Rejected messages

The outside is not trusted. A message the `incoming` Schema does not decode, or a socket frame that is not
JSON, is dropped before any machine sees it and reported as `SIGIL_PORT_REJECTED`, with the Schema's issue.

## Recording and time travel

With an `EventLog`, each message in and out is a `port` entry: `{ direction: "in" | "out", message }`, the
message encoded with its Schema. The session shows exactly what came in. The machine transitions a message
causes are recorded like any other, so a session loaded into a fresh app shows the same DOM.

While the replay travels, a message that comes in is held: the past stays on screen, and `resume` delivers
the held messages in the order they came, after each handle shows its actor again. Travelling runs no task,
so nothing is sent again.

## Flags

Elm's flags are the typed data a page gives an app when it starts. In sigil they are a Schema decoded once,
where the app starts, then given to what needs them: a component's props, a machine's `input`
(`useMachine(machine, { input })`), or a service's Layer. A server render's loader data is
`Router.readState()`, decoded with `RouterState`.

```ts snippets/ports.test.ts
const Flags = Schema.Struct({
  user: Schema.String,
  theme: Schema.Literals(["light", "dark"]),
})

const Greeting = component((flags: typeof Flags.Type) =>
  h.p(`Hello ${flags.user}`),
)
```

```ts snippets/ports.test.ts
    // What the page gives the app, as untrusted data.
    const given: unknown = { user: "ada", theme: "dark" }
    const flags = yield* Schema.decodeUnknownEffect(Flags)(given)
    const container = document.createElement("div")
    yield* render(Greeting(flags), container)
```

The notes example has a chat page whose port goes between the app's tabs over a `BroadcastChannel`
(`examples/notes/src/Chat.ts`).
