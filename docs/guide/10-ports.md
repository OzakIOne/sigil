# Ports

A **port** is the one typed door between an app and the outside world: a WebSocket, a server's event stream, a third-party widget, the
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

## Which one: Live keys or a port

Two things come from the server in real time, and each has one tool:

| What comes                                                     | Tool          | Who writes it                                             | Example                                                                                                             |
| -------------------------------------------------------------- | ------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Server data a page shows changed: reload it                    | **Live keys** | the loaders and queries that read the keys reload         | `Live.route("/live")` on the server, `follow("/live")` in the app: a note saved elsewhere reloads `key("note", id)` |
| Messages into or out of a machine: a feed, a chat, a game move | **a port**    | a machine: its state listens and turns each into an event | `Port.serve(prices, …)` on the server, `Port.layerEventSource(prices, url)` in the app; `prices.listen(self, …)`    |

Live keys carry no data, only which keys changed: what a page shows stays the loaders' data, read again from
the server. A port carries the data itself, decoded with its Schema, and the machine that listens is the only
writer of what it becomes. A WebSocket, a widget or another tab is a port too.

## Inside: machines listen and send

A state listens with `port.listen(self, (message) => event)` in its `.spawn`: each message that comes in,
decoded, becomes an event of the machine, for as long as the state lasts. A message this state does not want
maps to `undefined` and is skipped, so a port that carries many kinds of messages needs no catch-all event. A
message that comes while no state listens is dropped. Sending is work, so it is a task: `yield* port.send(message)`,
encoded with `outgoing`.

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

## Asking: a request and its answer

Some messages are questions: the app sends one and waits for the answer to it. `port.request(message, { reply })`
is that task. It listens first (an answer that comes at once is not missed), waits for the connection to be
`Open`, sends, and succeeds with the first incoming message that `reply` maps to a value: usually the one that
carries the id the message was sent with. `reply` returns `undefined` for any other message, which reaches
the states that listen as usual. No answer within `timeout` (10 s by default) fails the task with a
`PortTimeout`, so the task says what that becomes (`onFailure`). The answer is an ordinary port message, over
every connection: a socket, server-sent events with POST, or JS land; it is recorded like any other and held
while the replay travels.

```ts snippets/ports.test.ts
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
```

The id is the app's: a field of the message, minted where it is sent (`crypto.randomUUID()`), so the outside
needs no protocol besides answering with it. The chat example's composer sends a message and opens the
thread the server made for it in one task (`examples/chat/src/chat.ts`).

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

## Over HTTP: server-sent events

A port whose messages the server pushes needs no WebSocket: `Port.layerEventSource(port, url)` reads the
server-sent events of `url`, each event's `data` JSON decoded with `incoming`. `Port.serve(port, { path, events })`
is the server's side, a route of its `HttpRouter`: `events` is the Stream of messages for one app that connects,
each encoded with the same Schema. The port is declared once and imported by both, so the two sides cannot
disagree on a message. A port without `outgoing` sends nothing.

```ts snippets/ports.test.ts
// Shared by the server and the app: what the server pushes.
const prices = Port.make({
  name: "prices",
  incoming: Schema.Struct({ symbol: Schema.String, price: Schema.Number }),
})
```

```ts snippets/ports.test.ts
    // The server: GET /prices is a text/event-stream, each message encoded with `incoming`.
    const routes = Port.serve(prices, {
      path: "/prices",
      events: () => Stream.fromPubSub(quotes),
    })
```

```ts snippets/ports.test.ts
    // The app: the same port, connected to those events.
    const app = Port.layerEventSource(prices, `${origin}/prices`).pipe(
      Layer.provide(NodeHttpClient.layerNodeHttp),
```

The connection is open while a state listens: the first `listen` opens it, leaving the last listening state
closes it. A connection that closes or fails is opened again, waiting `reconnect` between attempts (a
`Schedule`; 250 ms doubling up to 10 s by default, starting over once a connection opens), and asks with the id
of the last event it got as `Last-Event-ID`. Give `Port.serve` an `id` for each message and its `events`
receives that id, so the server can send what was missed. A port with `outgoing` messages also gets
`{ post: url }`: each message the app sends is POSTed as JSON, and `Port.serve`'s `receive` handles it,
decoded with `outgoing` (anything else is a 400).

## Connection status

Where a port's connection is, is state like any other: `port.status(self, (status) => event)` in a state's
`.spawn` sends the current status, then each change, as an event of the machine. Views read it from the
machine; nothing else holds it. The status is a `Port.Status`: `Connecting` (not open yet), `Open`,
`Reconnecting` (it was open, it closed, it is opening again), and `Closed` (no state listens, or the
`reconnect` Schedule gave up). `Port.layerSocket` has the same status; a JS-land port is always `Open`.

```ts snippets/ports.test.ts
  // Watching listens: the connection is open while it lasts.
  .spawn(TickerState.Watching, ({ self }) =>
    prices.listen(self, (quote) => TickerEvent.Priced({ price: quote.price })),
  )
  // Where the connection is, as state: Connecting, Open, Reconnecting.
  .spawn(TickerState.Watching, ({ self }) =>
    prices.status(self, (status) => TickerEvent.Link({ status })),
  )
```

Like messages, a status change that comes while the replay travels is held until `resume`.

## Rejected messages

The outside is not trusted. A message the `incoming` Schema does not decode, or a socket frame or event that
is not JSON, is dropped before any machine sees it and reported as `SIGIL_PORT_REJECTED`, with the Schema's issue.

## Recording and time travel

With an `EventLog`, each message in and out is a `port` entry: `{ direction: "in" | "out", message }`, the
message encoded with its Schema. The recording shows exactly what came in. The machine transitions a message
causes are recorded like any other, so a recording loaded into a fresh app shows the same DOM.

While the replay travels, a message that comes in is held: the past stays on screen, and `resume` delivers
the held messages in the order they came, after each handle shows its actor again. Travelling runs no task,
so nothing is sent again.

## Flags

Elm's flags are the typed data a page gives an app when it starts. In sigil they are a Schema decoded once,
where the app starts, then given to what needs them: a component's props, a machine's `input`
(`useMachine(machine, { input })`), or a service's Layer. A server render's loader data needs
no flags: the router reads it from the page (see [Server](11-server.md)).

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
(`examples/notes/src/Chat.ts`). The dashboard example's prices are a port over server-sent events, served by
`Port.serve` (`examples/dashboard/src/Market.ts`).
