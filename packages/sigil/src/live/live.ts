import { type Duration, Effect, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import type { HttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { note } from "../log/log.ts"
import { Router } from "../router/router.ts"
import { events } from "../sse/sse.ts"

/**
 * The browser side of live queries. The server's live channel
 * (`sigil/server`'s `Live`) sends the reactivity keys each write invalidated
 * as server-sent events; `follow` invalidates them here, so every loader that
 * reads one reloads in place.
 *
 * Events carry ids; a first connection gets a `ready` event with the current
 * one. After a lost connection, `events` reconnects with
 * `Last-Event-ID` and the server replays the keys sent meanwhile; when it no
 * longer has them (it restarted, or too many events passed) it sends `reset`
 * and `follow` reloads every keyed loader (`router.refresh`).
 */

/** The data of an `invalidate` event; `reset` carries no keys. */
export const Invalidation = Schema.Struct({
  keys: Schema.Array(Schema.String),
  origin: Schema.optional(Schema.String),
})
export type Invalidation = typeof Invalidation.Type

/** The request header that names the page a write came from. */
export const originHeader = "x-sigil-origin"

/**
 * This page's id. Send it as `originHeader` with a write whose keys this page
 * already handled (it invalidated them, or applied the write's
 * `RouterState`): `follow` then ignores the echo of that write.
 */
export const origin: string = SecureRandom.uuidV4Unsafe()

export interface FollowOptions {
  /** The live id of the server render (`RouterState.live`): replays what happened since. */
  readonly lastEventId?: string | undefined
  /** Delay before reconnecting until the server sends `retry:`. */
  readonly retry?: Duration.Input
}

/**
 * Follows the live channel at `url` for as long as it runs: fork it in the
 * Scope of the app (`Effect.forkScoped`). Needs the `Router`, the
 * `Reactivity` it listens to, and an `HttpClient`.
 */
export const follow = (
  url: string,
  options: FollowOptions = {},
): Effect.Effect<
  void,
  Schema.SchemaError,
  HttpClient.HttpClient | Reactivity.Reactivity | Router
> =>
  Effect.gen(function* () {
    const router = yield* Router
    const reactivity = yield* Reactivity.Reactivity
    yield* events(url, Invalidation, {
      ...(options.retry === undefined ? {} : { retry: options.retry }),
      ...(options.lastEventId === undefined
        ? {}
        : { lastEventId: options.lastEventId }),
    }).pipe(
      Stream.runForEach((event) =>
        event.event === "reset"
          ? Effect.andThen(
              note("invalidate", "reset", { from: "live", keys: [] }),
              router.refresh,
            )
          : event.event !== "invalidate" || event.data.origin === origin
            ? Effect.void
            : Effect.andThen(
                note("invalidate", "live", {
                  from: "live",
                  keys: event.data.keys,
                }),
                reactivity.invalidate(event.data.keys),
              ),
      ),
    )
  })
