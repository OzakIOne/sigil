import { Cause, Context, Effect, Layer, Result, Schedule, Schema } from "effect"
import { Socket } from "effect/socket"
import { SIGIL_PORT_REJECTED, diagnose } from "../diagnostics/index.ts"
import { EventLog, type Json, note } from "../log/log.ts"
import { Replay, type ReplayShape } from "../replay/replay.ts"

/**
 * Ports, after Elm's: the one typed door between an app and the outside world
 * (a WebSocket, a third-party widget, the page that embeds the app,
 * `postMessage`). A port has a name and two Schemas: `incoming`, what the
 * outside sends in, and `outgoing`, what the app sends out. Both encode to
 * JSON values, the form messages travel and are recorded in.
 *
 * Inside, machines own the state: a state listens with
 * `port.listen(self, (message) => Event.X(…))` in its `.spawn` (the
 * subscription lasts as long as the state), and a task sends with
 * `yield* port.send(message)`. Both need the port's `Connected<Name>`
 * service, so a port nothing connects fails to compile where the app is
 * assembled. Outside, `Port.app(...ports)` connects them to JS land
 * (`app.ports.chat.subscribe(fn)`, `app.ports.chat.send(json)`) and
 * `Port.layerSocket(port)` to an Effect `Socket`.
 *
 * Every incoming message is decoded with `incoming`: one it rejects is
 * reported as `SIGIL_PORT_REJECTED` and dropped, so it never reaches state.
 * With an `EventLog`, every message in and out is a `port` entry (`direction`
 * and the Schema-encoded `message`). While the replay travels, incoming
 * messages are held and delivered on `resume`, in the order they came;
 * travelling runs no task, so nothing is sent again.
 */

/** The service that connects the port `Name` to the outside: what `listen` and `send` need. */
declare const ConnectedId: unique symbol
export interface Connected<Name extends string> {
  readonly [ConnectedId]: Name
}

/** What a port connection does, given to its adapter. */
interface Channel<In, InE, OutE> {
  /** Decodes `message` from the outside and delivers it to the listening states; false when rejected. */
  readonly deliver: (message: unknown) => boolean
  /** Reports a message that is not even JSON. */
  readonly reject: (why: string) => void
  /** Calls `listener` with each delivered message; returns the unsubscribe. */
  readonly listen: (listener: (message: In) => void) => () => void
  /** Adds where outgoing messages go; returns the removal. */
  readonly sink: (sink: (message: OutE) => Effect.Effect<void>) => () => void
  /** Sends an encoded message to every sink, recorded. */
  readonly send: (message: OutE) => Effect.Effect<void>
  readonly encodeIn: (message: In) => InE
}

/** The part of a machine's `self` (state work's) that `listen` sends with. */
export interface Listener<E> {
  readonly client: { readonly send: (event: E) => void }
}

export interface Port<
  Name extends string,
  In,
  InE extends Json,
  Out,
  OutE extends Json,
> {
  readonly name: Name
  readonly incoming: Schema.Codec<In, InE>
  readonly outgoing: Schema.Codec<Out, OutE>
  /** @internal the connection's service key. */
  readonly key: Context.Service<Connected<Name>, Channel<In, InE, OutE>>
  /** Sends `message` out, encoded with `outgoing`: an Effect for a machine's task. */
  readonly send: (message: Out) => Effect.Effect<void, never, Connected<Name>>
  /**
   * Sends `toEvent(message)` to `self` for each message that comes in, until
   * interrupted: yield it in a state's `.spawn`, so leaving the state stops
   * listening. A message that comes while no state listens is dropped.
   */
  readonly listen: <E>(
    self: Listener<E>,
    toEvent: (message: In) => E,
  ) => Effect.Effect<never, never, Connected<Name>>
}

/** Any port. */
/* eslint-disable typescript/no-explicit-any -- a port's message types are invariant */
export type AnyPort = Port<any, any, any, any, any>
/* eslint-enable typescript/no-explicit-any */

/** The JS side of a port: what the page around the app holds. */
export interface PortHandle<InE, OutE> {
  /**
   * Sends `message` into the app. It is decoded with the port's `incoming`
   * Schema: false when it is rejected (and reported as `SIGIL_PORT_REJECTED`).
   * Messages sent before the app runs are held until it does.
   */
  readonly send: (message: InE) => boolean
  /** Calls `listener` with each message the app sends out, encoded; returns the unsubscribe. */
  readonly subscribe: (listener: (message: OutE) => void) => () => void
}

/** The handles of `ports`, by port name. */
/* eslint-disable typescript/no-explicit-any -- a port's message types are invariant */
export type Handles<Ports extends ReadonlyArray<AnyPort>> = {
  readonly [P in Ports[number] as P["name"]]: P extends Port<
    any,
    any,
    infer InE,
    any,
    infer OutE
  >
    ? PortHandle<InE, OutE>
    : never
}
/* eslint-enable typescript/no-explicit-any */

type ConnectedOf<Ports extends ReadonlyArray<AnyPort>> = Connected<
  Ports[number]["name"]
>

/**
 * A port: its `name`, what comes in (`incoming`) and what goes out
 * (`outgoing`). Both Schemas must encode to JSON values. Few ports, rich
 * messages: make each a tagged union.
 */
export const make = <
  const Name extends string,
  In,
  InE extends Json,
  Out,
  OutE extends Json,
>(options: {
  readonly name: Name
  readonly incoming: Schema.Codec<In, InE>
  readonly outgoing: Schema.Codec<Out, OutE>
}): Port<Name, In, InE, Out, OutE> => {
  const key = Context.Service<Connected<Name>, Channel<In, InE, OutE>>(
    `sigil/port/${options.name}`,
  )
  const encode = Schema.encodeSync(options.outgoing)
  return {
    ...options,
    key,
    send: (message) =>
      Effect.flatMap(key, (channel) =>
        Effect.suspend(() => channel.send(encode(message))),
      ),
    listen: (self, toEvent) =>
      Effect.flatMap(key, (channel) =>
        Effect.acquireUseRelease(
          Effect.sync(() =>
            channel.listen((message) => self.client.send(toEvent(message))),
          ),
          () => Effect.never,
          (stop) => Effect.sync(stop),
        ),
      ),
  }
}

/** A port's connection, run with the services it was built with (the event log, the replay). */
const connect = <In, InE extends Json, OutE extends Json>(
  port: { readonly name: string; readonly incoming: Schema.Codec<In, InE> },
  services: Context.Context<never>,
  replay: ReplayShape,
): Channel<In, InE, OutE> => {
  const decode = Schema.decodeResult(port.incoming)
  const encodeIn = Schema.encodeSync(port.incoming)
  const listeners = new Set<(message: In) => void>()
  const sinks = new Set<(message: OutE) => Effect.Effect<void>>()
  const run = Effect.runSyncWith(services)
  const reject = (why: string) =>
    run(diagnose(SIGIL_PORT_REJECTED, { where: `port "${port.name}": ${why}` }))
  return {
    deliver: (message) => {
      const decoded = decode(message as InE)
      if (Result.isFailure(decoded)) {
        reject(decoded.failure.message)
        return false
      }
      const value = decoded.success
      replay.whenLive(() => {
        run(
          note("port", port.name, {
            direction: "in",
            message: encodeIn(value),
          }),
        )
        for (const listener of Array.from(listeners)) listener(value)
      })
      return true
    },
    reject,
    listen: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    sink: (sink) => {
      sinks.add(sink)
      return () => sinks.delete(sink)
    },
    send: (message) =>
      Effect.andThen(
        // Recorded in the sender's span, in the log the port was connected with.
        Effect.provide(
          note("port", port.name, { direction: "out", message }),
          services,
        ),
        Effect.forEach([...sinks], (sink) => sink(message), { discard: true }),
      ),
    encodeIn,
  }
}

/** The services a connection records with, read where its Layer is built. */
const servicesOf = Effect.gen(function* () {
  const log = yield* EventLog
  const replay = yield* Replay
  return {
    services: Context.make(EventLog, log).pipe(
      Context.add(Replay, replay),
    ) as Context.Context<never>,
    replay,
  }
})

/**
 * Connects `ports` to JS land, like an Elm app's `app.ports`: provide
 * `layer` to the app (with the `EventLog` and `Replay` it records in), and
 * the page around it uses `ports.<name>.subscribe(fn)` for what the app
 * sends out and `ports.<name>.send(json)` for what goes in.
 */
export const app = <const Ports extends ReadonlyArray<AnyPort>>(
  ...ports: Ports
): {
  readonly ports: Handles<Ports>
  readonly layer: Layer.Layer<ConnectedOf<Ports>>
} => {
  const slots = ports.map((port) => {
    const subscribers = new Set<(message: unknown) => void>()
    const held: Array<unknown> = []
    let channel: Channel<unknown, Json, Json> | undefined
    const handle: PortHandle<unknown, unknown> = {
      send: (message) => {
        if (channel !== undefined) return channel.deliver(message)
        held.push(message)
        return true
      },
      subscribe: (listener) => {
        subscribers.add(listener)
        return () => subscribers.delete(listener)
      },
    }
    const open = Effect.gen(function* () {
      const { services, replay } = yield* servicesOf
      const connected = connect(port, services, replay)
      const unsink = connected.sink((message) =>
        Effect.sync(() => {
          for (const subscriber of Array.from(subscribers)) subscriber(message)
        }),
      )
      channel = connected
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          unsink()
          if (channel === connected) channel = undefined
        }),
      )
      for (const message of held.splice(0)) connected.deliver(message)
      return Context.make(port.key, connected)
    })
    return { name: port.name, handle, open }
  })
  return {
    ports: Object.fromEntries(
      slots.map((slot) => [slot.name, slot.handle]),
    ) as Handles<Ports>,
    layer: Layer.effectContext(
      Effect.map(
        Effect.forEach(slots, (slot) => slot.open),
        (contexts) => {
          let all = Context.empty() as Context.Context<unknown>
          for (const context of contexts) all = Context.merge(all, context)
          return all
        },
      ),
    ) as Layer.Layer<ConnectedOf<Ports>>,
  }
}

const JsonText = Schema.fromJsonString(Schema.Json)

/** 250 ms, doubling, at most 10 s between attempts. */
const reconnectDefault = Schedule.min([
  Schedule.exponential("250 millis"),
  Schedule.spaced("10 seconds"),
])
const parseJson = Schema.decodeResult(JsonText)
const stringify = Schema.encodeSync(JsonText)

/**
 * Connects `port` to the current `Socket` (`Socket.layerWebSocket(url)`):
 * each text frame that comes in is parsed as JSON and decoded with
 * `incoming`; each message the app sends goes out as one JSON text frame.
 * The socket is read while the Layer's Scope is open; a frame that is not
 * JSON is reported like a rejected message. A connection that closes or
 * fails to open is opened again, waiting `reconnect` between attempts
 * (250 ms doubling up to 10 s by default; the wait starts over once a
 * connection opens), and messages sent meanwhile wait for it. Like the
 * socket, a port delivers at most once: a message sent while the server is
 * closing the connection is lost (an outbox is the way to deliver a write).
 */
export const layerSocket = <
  Name extends string,
  In,
  InE extends Json,
  Out,
  OutE extends Json,
>(
  port: Port<Name, In, InE, Out, OutE>,
  options: { readonly reconnect?: Schedule.Schedule<unknown, unknown> } = {},
): Layer.Layer<Connected<Name>, never, Socket.Socket> =>
  Layer.effect(
    port.key,
    Effect.gen(function* () {
      const { services, replay } = yield* servicesOf
      const socket = yield* Socket.Socket
      const channel = connect<In, InE, OutE>(port, services, replay)
      const writer = yield* socket.writer
      channel.sink((message) =>
        writer
          .write(stringify(message))
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning(`port "${port.name}": write failed`, cause),
            ),
          ),
      )
      const parse = (frame: string) => {
        const message = parseJson(frame)
        if (Result.isFailure(message))
          channel.reject(`a frame that is not JSON: ${frame}`)
        else channel.deliver(message.success)
      }
      const reconnect = options.reconnect ?? reconnectDefault
      // One connection: opened (retried until it opens), then read until it closes.
      const connection = Effect.scoped(
        Effect.gen(function* () {
          const pull = yield* Socket.readerString(socket).pipe(
            Effect.retry(reconnect),
          )
          while (true) for (const frame of yield* pull) parse(frame)
        }),
      ).pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logDebug(`port "${port.name}": socket closed`, cause),
        ),
      )
      yield* Effect.forkScoped(Effect.forever(connection))
      return channel
    }),
  )
