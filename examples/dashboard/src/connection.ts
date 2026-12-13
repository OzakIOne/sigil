import { Schema, Stream } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Market } from "./Market.ts"

/**
 * The feed's lifecycle as a statechart. The price stream is work owned by
 * `Live`, so pausing or disconnecting interrupts it: there is no "is the
 * interval still running?" flag anywhere. Retries back off with a timeout
 * owned by `Retrying`, and a connect result that arrives after the user
 * disconnected is dropped, because it belongs to the `Connecting` it left.
 */
export const ConnectionState = State({
  Offline: {},
  Connecting: { attempt: Schema.Number },
  Retrying: { attempt: Schema.Number },
  Live: {},
  Paused: {},
})
export type ConnectionState = typeof ConnectionState.Type

export const ConnectionEvent = Event({
  Connect: {},
  Connected: {},
  Failed: {},
  Retry: {},
  Pause: {},
  Resume: {},
  Disconnect: {},
})
export type ConnectionEvent = typeof ConnectionEvent.Type

export const connection = Machine.make({
  name: "feed",
  state: ConnectionState,
  event: ConnectionEvent,
  initial: ConnectionState.Offline,
})
  .on(ConnectionState.Offline, ConnectionEvent.Connect, () =>
    ConnectionState.Connecting({ attempt: 1 }),
  )
  .task(
    ConnectionState.Connecting,
    ({ state }) => Market.use((market) => market.connect(state.attempt)),
    {
      onSuccess: (ok) =>
        ok ? ConnectionEvent.Connected : ConnectionEvent.Failed,
    },
  )
  .on(
    ConnectionState.Connecting,
    ConnectionEvent.Connected,
    () => ConnectionState.Live,
  )
  .on(ConnectionState.Connecting, ConnectionEvent.Failed, ({ state }) =>
    ConnectionState.Retrying({ attempt: state.attempt }),
  )
  .timeout(ConnectionState.Retrying, {
    duration: (state) => state.attempt * 800,
    event: ConnectionEvent.Retry,
  })
  .on(ConnectionState.Retrying, ConnectionEvent.Retry, ({ state }) =>
    ConnectionState.Connecting({ attempt: state.attempt + 1 }),
  )
  .on(ConnectionState.Retrying, ConnectionEvent.Connect, ({ state }) =>
    ConnectionState.Connecting({ attempt: state.attempt + 1 }),
  )
  // The price stream (an SSE connection in the app) is owned by Live: Pause and Disconnect close it.
  .spawn(ConnectionState.Live, () =>
    Market.use((market) => Stream.runForEach(market.updates, market.apply)),
  )
  .on(ConnectionState.Live, ConnectionEvent.Pause, () => ConnectionState.Paused)
  .on(
    ConnectionState.Paused,
    ConnectionEvent.Resume,
    () => ConnectionState.Live,
  )
  .onAny(ConnectionEvent.Disconnect, () => ConnectionState.Offline)
