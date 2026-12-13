import { Context, Effect, Layer, Random, Schema } from "effect"
import { Port } from "sigil/port"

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

/** One price change, as the server sends it. */
export const QuoteUpdate = Schema.Struct({
  symbol: Schema.String,
  price: Schema.Number,
  change: Schema.Number,
})
export type QuoteUpdate = typeof QuoteUpdate.Type

/** A quote, as the feed machine holds it: one row of the table. */
export const Quote = QuoteUpdate
export type Quote = QuoteUpdate

/**
 * The price feed: what the server pushes. Declared once, here: the server
 * serves it (`Port.serve` in `quotesServer.ts`) and the app reads it
 * (`Port.layerEventSource` in `main.ts`), with the same Schema.
 */
export const quoteFeed = Port.make({ name: "quotes", incoming: QuoteUpdate })

/** The market's symbol search, made up locally. */
export class Market extends Context.Service<
  Market,
  {
    readonly search: (query: string) => Effect.Effect<ReadonlyArray<string>>
  }
>()("sigil-dashboard/Market") {
  static readonly layer = Layer.succeed(
    Market,
    Market.of({
      search: (query) =>
        Effect.sleep(150 + query.length * 60).pipe(
          Effect.as(
            symbols.filter((s) =>
              s.toLowerCase().includes(query.toLowerCase()),
            ),
          ),
        ),
    }),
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
