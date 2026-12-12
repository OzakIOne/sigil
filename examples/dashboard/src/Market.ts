import {
  Context,
  Effect,
  Layer,
  PubSub,
  Random,
  Schedule,
  Schema,
  Stream,
} from "effect"
import { Event, Machine, State } from "effect-machine"
import { FetchHttpClient, HttpClient } from "effect/http"
import { events } from "sigil/sse"

export const symbols = [
  "EFCT",
  "SGNL",
  "FIBR",
  "LAYR",
  "SCHM",
  "STRM",
  "SCOP",
  "CLCK",
] as const

/** One price change, as the server sends it in each `data:` field. */
export const QuoteUpdate = Schema.Struct({
  symbol: Schema.String,
  price: Schema.Number,
  change: Schema.Number,
})
export type QuoteUpdate = typeof QuoteUpdate.Type

/** A quote, as the quotes machine holds it: one row of the table. */
export const Quote = QuoteUpdate
export type Quote = QuoteUpdate

/**
 * The market. `updates` is where prices come from: the `/api/quotes`
 * server-sent events in the app, a simulation in tests. The connection
 * machine runs it only while it is `Live`, and hands each update to
 * `apply`, which publishes it on `received`: an inbound stream, not state.
 * The quotes machine is the only writer of prices.
 */
export class Market extends Context.Service<
  Market,
  {
    readonly updates: Stream.Stream<QuoteUpdate>
    readonly apply: (update: QuoteUpdate) => Effect.Effect<void>
    readonly received: Stream.Stream<QuoteUpdate>
    readonly connect: (attempt: number) => Effect.Effect<boolean>
    readonly search: (query: string) => Effect.Effect<ReadonlyArray<string>>
  }
>()("sigil-dashboard/Market") {
  static readonly make = Effect.fnUntraced(function* (
    updates: Stream.Stream<QuoteUpdate>,
  ) {
    const pubsub = yield* PubSub.unbounded<QuoteUpdate>()
    return Market.of({
      updates,
      apply: (update) => Effect.asVoid(PubSub.publish(pubsub, update)),
      received: Stream.fromPubSub(pubsub),
      connect: (attempt) =>
        Effect.sleep(400).pipe(
          Effect.andThen(Random.next),
          Effect.map((r) => attempt > 1 || r > 0.4),
        ),
      search: (query) =>
        Effect.sleep(150 + query.length * 60).pipe(
          Effect.as(
            symbols.filter((s) =>
              s.toLowerCase().includes(query.toLowerCase()),
            ),
          ),
        ),
    })
  })

  /** Prices from the server, over SSE. A malformed event is logged and ends the stream until the next `Live`. */
  static readonly layer = Layer.effect(
    Market,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      return yield* Market.make(
        events("/api/quotes", QuoteUpdate).pipe(
          Stream.map((event) => event.data),
          Stream.catchTag("SchemaError", (error) =>
            Stream.fromEffect(
              Effect.logError("bad quote from /api/quotes", error),
            ).pipe(Stream.drain),
          ),
          Stream.provideService(HttpClient.HttpClient, client),
        ),
      )
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer))

  /** Prices made up locally every `everyMs`, for tests. */
  static readonly layerSimulated = (everyMs = 120) =>
    Layer.effect(
      Market,
      Market.make(
        Stream.fromEffectSchedule(
          randomUpdate(new Map()),
          Schedule.spaced(everyMs),
        ),
      ),
    )
}

/** The next update of a random walk over `symbols`; `prices` holds the walk's state. */
export const randomUpdate = Effect.fnUntraced(function* (
  prices: Map<string, number>,
) {
  const index = yield* Random.nextIntBetween(0, symbols.length - 1)
  const symbol = symbols[index]!
  const change = Math.round(((yield* Random.next) - 0.5) * 400) / 100
  const price =
    Math.round(((prices.get(symbol) ?? 100 + index * 17) + change) * 100) / 100
  prices.set(symbol, price)
  return { symbol, price, change }
})

export const QuotesState = State({
  Shown: { quotes: Schema.Array(Quote), ticks: Schema.Number },
})
export const QuotesEvent = Event({ Received: { update: QuoteUpdate } })

/**
 * The prices: one state, written by each update the market receives. Views
 * project `quotes`, so an update rewrites one row's two cells, not a table.
 */
export const quotes = Machine.make({
  state: QuotesState,
  event: QuotesEvent,
  initial: QuotesState.Shown({
    quotes: symbols.map((symbol, i) => ({
      symbol,
      price: 100 + i * 17,
      change: 0,
    })),
    ticks: 0,
  }),
})
  .on(QuotesState.Shown, QuotesEvent.Received, ({ state, event }) =>
    QuotesState.Shown({
      quotes: state.quotes.map((quote) =>
        quote.symbol === event.update.symbol ? event.update : quote,
      ),
      ticks: state.ticks + 1,
    }),
  )
  .spawn(
    QuotesState.Shown,
    ({ self }) =>
      Market.use((market) =>
        Stream.runForEach(market.received, (update) =>
          self.send(QuotesEvent.Received({ update })),
        ),
      ),
    { name: "receive" },
  )
