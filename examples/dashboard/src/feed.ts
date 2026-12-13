import { Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Port } from "sigil/port"
import { Quote, QuoteUpdate, quoteFeed, symbols } from "./Market.ts"

const Prices = { quotes: Schema.Array(Quote), ticks: Schema.Number }

/**
 * The price feed as a statechart, and the only writer of prices. `Live`
 * listens to the quote port: the connection is open while it lasts, so
 * pausing or disconnecting closes it. `Live` also holds where the
 * connection is (`link`: Connecting, Open, Reconnecting), heard from the
 * port; the port reconnects on its own and the badge shows it.
 */
export const FeedState = State({
  Offline: Prices,
  Live: { ...Prices, link: Port.Status },
  Paused: Prices,
})
export type FeedState = typeof FeedState.Type

export const FeedEvent = Event({
  Connect: {},
  Pause: {},
  Resume: {},
  Disconnect: {},
  Received: { update: QuoteUpdate },
  Link: { status: Port.Status },
})
export type FeedEvent = typeof FeedEvent.Type

export const feed = Machine.make({
  name: "feed",
  state: FeedState,
  event: FeedEvent,
  initial: FeedState.Offline({
    quotes: symbols.map((symbol, i) => ({
      symbol,
      price: 100 + i * 17,
      change: 0,
    })),
    ticks: 0,
  }),
})
  .on(FeedState.Offline, FeedEvent.Connect, ({ state }) =>
    FeedState.Live.with(state, { link: "Connecting" }),
  )
  .spawn(FeedState.Live, ({ self }) =>
    quoteFeed.listen(self, (update) => FeedEvent.Received({ update })),
  )
  .spawn(FeedState.Live, ({ self }) =>
    quoteFeed.status(self, (status) => FeedEvent.Link({ status })),
  )
  // An update rewrites one quote: views project `quotes`, so one row's two cells change.
  .on(FeedState.Live, FeedEvent.Received, ({ state, event }) =>
    FeedState.Live.with(state, {
      quotes: state.quotes.map((quote) =>
        quote.symbol === event.update.symbol ? event.update : quote,
      ),
      ticks: state.ticks + 1,
    }),
  )
  .on(FeedState.Live, FeedEvent.Link, ({ state, event }) =>
    FeedState.Live.with(state, { link: event.status }),
  )
  .on(FeedState.Live, FeedEvent.Pause, ({ state }) =>
    FeedState.Paused.with(state),
  )
  .on(FeedState.Paused, FeedEvent.Resume, ({ state }) =>
    FeedState.Live.with(state, { link: "Connecting" }),
  )
  .onAny(FeedEvent.Disconnect, ({ state }) => FeedState.Offline.with(state))
