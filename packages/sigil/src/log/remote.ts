import { type Duration, Effect, Layer, Schedule, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Batch } from "./entry.ts"
import { type Entry, EventLog, makeLog } from "./log.ts"

export interface RemoteOptions {
  /** Where the devtools take entries: `${path}/log` of `Devtools.layer`, such as `/__sigil/log`. */
  readonly url: string
  /** This page's id in the devtools; a new one by default. */
  readonly page?: string
  readonly capacity?: number
  /** How often new entries are sent (250 ms). */
  readonly interval?: Duration.Input
}

const encode = Schema.encodeEffect(Schema.fromJsonString(Batch))

/**
 * `EventLog.layer` plus a fiber that posts new entries to the devtools in
 * batches. A failed post keeps its entries and sends them again with the
 * next batch; the devtools ignore entries they already have. Needs an
 * `HttpClient`.
 */
export const layerRemote = (options: RemoteOptions) =>
  Layer.effect(
    EventLog,
    Effect.gen(function* () {
      const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
      const page = options.page ?? SecureRandom.uuidV4Unsafe()
      const log = makeLog(options.capacity)
      let unsent: ReadonlyArray<Entry> = []
      const unsubscribe = log.subscribe((entry) => {
        unsent = [...unsent, entry]
      })
      const send = Effect.suspend(() => {
        const entries = unsent
        if (entries.length === 0) return Effect.void
        return encode({
          page,
          ...(typeof location === "undefined" ? {} : { href: location.href }),
          entries,
        }).pipe(
          Effect.flatMap((body) =>
            client.execute(
              HttpClientRequest.post(options.url).pipe(
                HttpClientRequest.bodyText(body, "application/json"),
              ),
            ),
          ),
          Effect.tap(() =>
            Effect.sync(() => {
              unsent = unsent.slice(entries.length)
            }),
          ),
          Effect.ignore,
        )
      })
      // Runs after the sender is interrupted: one last send of what is left.
      yield* Effect.addFinalizer(() =>
        Effect.andThen(Effect.sync(unsubscribe), send),
      )
      yield* Effect.forkScoped(
        Effect.repeat(send, Schedule.spaced(options.interval ?? 250)),
      )
      return log
    }),
  )
