import {
  Cause,
  Duration,
  Effect,
  Option,
  Ref,
  Schema,
  type Scope,
  Stream,
} from "effect"
import { Sse } from "effect/encoding"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { type Accessor, signal } from "../signal/core.ts"

/**
 * Server-sent events, decoded with a Schema, as an Effect Stream or a signal.
 *
 * Built on Effect's `HttpClient` and `Sse` parser rather than the browser's
 * `EventSource`: events are typed, a decode error is a typed failure, the
 * connection is a fiber that the owner interrupts, it runs in Node and in
 * tests, and requests can carry headers. Reconnection follows `EventSource`:
 * after the server closes the stream, it waits the last `retry:` delay and
 * reconnects with `Last-Event-ID`. A network error or a non-2xx response
 * doubles that delay for each failure in a row (at most 30 seconds) until a
 * connection succeeds. A decode error is not retried: the same data would
 * fail again.
 */

export interface ServerEvent<A> {
  /** The `event:` field; `"message"` when the server sent none. */
  readonly event: string
  readonly id: string | undefined
  readonly data: A
}

export interface EventsOptions {
  /** Delay before reconnecting until the server sends `retry:`. Default 1 second. */
  readonly retry?: Duration.Input
  /** Only events with this `event:` name. */
  readonly event?: string
  /**
   * Sent as `Last-Event-ID` on the first connection, so a server that keeps
   * recent events replays those after it, such as the id embedded in a
   * server-rendered page.
   */
  readonly lastEventId?: string
}

/**
 * The events of `url`, forever. Each `data:` field is parsed as JSON, then
 * decoded with `schema`. Effect's `Sse.decode` channel ends the stream on a
 * `retry:` line; by the SSE spec `retry:` only sets the reconnection delay, so
 * this parses with `Sse.makeParser` and keeps the connection open.
 */
export const events = <A, R>(
  url: string,
  schema: Schema.ConstraintDecoder<A, R>,
  options: EventsOptions = {},
): Stream.Stream<
  ServerEvent<A>,
  Schema.SchemaError,
  HttpClient.HttpClient | R
> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const lastId = yield* Ref.make<string | undefined>(options.lastEventId)
      const delay = yield* Ref.make(
        Duration.fromInputUnsafe(options.retry ?? "1 second"),
      )
      const failures = yield* Ref.make(0)
      const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
      const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(schema))
      const connection = Stream.unwrap(
        Effect.gen(function* () {
          const id = yield* Ref.get(lastId)
          const request = HttpClientRequest.get(url).pipe(
            HttpClientRequest.setHeader("accept", "text/event-stream"),
            id === undefined
              ? (request) => request
              : HttpClientRequest.setHeader("last-event-id", id),
          )
          let parsed: Array<Sse.AnyEvent> = []
          const parser = Sse.makeParser((event) => parsed.push(event))
          // HttpClientResponse.stream keeps the response open while the body is read.
          return HttpClientResponse.stream(
            client
              .execute(request)
              .pipe(Effect.tap(() => Ref.set(failures, 0))),
          ).pipe(
            Stream.decodeText,
            Stream.mapEffect((chunk) =>
              Effect.gen(function* () {
                const tooLarge = parser.feed(chunk)
                if (tooLarge !== undefined) return yield* tooLarge
                const batch = parsed
                parsed = []
                const out: Array<ServerEvent<A>> = []
                for (const event of batch) {
                  if (event._tag === "Retry") {
                    yield* Ref.set(delay, event.duration)
                    continue
                  }
                  if (event.id !== undefined) yield* Ref.set(lastId, event.id)
                  if (
                    options.event !== undefined &&
                    event.event !== options.event
                  )
                    continue
                  out.push({
                    event: event.event,
                    id: event.id,
                    data: yield* decode(event.data),
                  })
                }
                return out
              }),
            ),
            Stream.flattenIterable,
          )
        }),
      ).pipe(
        Stream.catchTag(["HttpClientError", "SseError"], (error) =>
          Stream.fromEffect(
            Effect.logDebug("sigil/sse: connection lost, reconnecting", error),
          ).pipe(
            Stream.drain,
            Stream.ensuring(Ref.update(failures, (n) => n + 1)),
          ),
        ),
      )
      const wait = Stream.fromEffect(
        Effect.gen(function* () {
          const base = yield* Ref.get(delay)
          const failed = yield* Ref.get(failures)
          yield* Effect.sleep(
            Duration.min(
              Duration.times(base, 2 ** Math.max(0, Math.min(failed, 16) - 1)),
              Duration.seconds(30),
            ),
          )
        }),
      ).pipe(Stream.drain)
      return Stream.concat(connection, wait).pipe(Stream.forever)
    }),
  )

/**
 * The latest event of `url` as a signal, for the lifetime of the current
 * component; yield it in a component body, which then needs an `HttpClient`.
 * `Initial` (waiting) until the first event, then `Success` with the latest
 * data; a decode error ends the stream as a `Failure`.
 */
export const sse = <A, R>(
  url: string,
  schema: Schema.ConstraintDecoder<A, R>,
  options?: EventsOptions,
): Effect.Effect<
  Accessor<AsyncResult.AsyncResult<A, Schema.SchemaError>>,
  never,
  HttpClient.HttpClient | R | Scope.Scope
> =>
  Effect.gen(function* () {
    const value = signal<AsyncResult.AsyncResult<A, Schema.SchemaError>>(
      AsyncResult.initial(true),
    )
    yield* Stream.runForEach(events(url, schema, options), (event) =>
      Effect.sync(() => value.set(AsyncResult.success(event.data))),
    ).pipe(
      Effect.catchCauseIf(
        (cause) => !Cause.hasInterruptsOnly(cause),
        (cause) =>
          Effect.sync(() =>
            value.set(
              AsyncResult.failureWithPrevious(cause, {
                previous: Option.some(value.peek()),
              }),
            ),
          ),
      ),
      Effect.forkScoped,
    )
    return value as Accessor<AsyncResult.AsyncResult<A, Schema.SchemaError>>
  })
