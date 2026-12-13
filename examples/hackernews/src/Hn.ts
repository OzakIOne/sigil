import { Context, Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"

/**
 * The Hacker News data source. Stories and threads come from the
 * node-hnapi mirror (one request per thread, comments nested), users from
 * the official Firebase API, as in both sources this example was ported from
 * (SolidStart's `lib/api.ts`, Solid 2's `server/hn.ts`). Everything goes
 * through Effect's `HttpClient`, so the browser and the server use `fetch`
 * and the tests a client that answers from fixtures.
 */

/** The five feeds, by their path segment. `top` is also `/`. */
export const Feed = Schema.Literals(["top", "new", "show", "ask", "job"])
export type Feed = typeof Feed.Type

export const feeds: ReadonlyArray<Feed> = Feed.literals

/** The node-hnapi endpoint of each feed. */
const feedPath: Record<Feed, string> = {
  top: "news",
  new: "newest",
  show: "show",
  ask: "ask",
  job: "jobs",
}

/** One row of a feed. Jobs have no points and no author. */
export const Story = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  points: Schema.NullOr(Schema.Number),
  user: Schema.NullOr(Schema.String),
  time_ago: Schema.String,
  comments_count: Schema.Number,
  type: Schema.String,
  /** An absolute URL for links; `item?id=…` for Ask HN posts. */
  url: Schema.optionalKey(Schema.String),
  /** Only for links to another site. */
  domain: Schema.optionalKey(Schema.String),
})
export type Story = typeof Story.Type

export const Stories = Schema.Array(Story)

/** A comment and its replies; a deleted comment has no author. */
export interface Comment {
  readonly id: number
  readonly user?: string | undefined
  readonly time_ago: string
  /** HN's HTML: `<p>`, `<a>`, `<i>`, `<pre><code>`. */
  readonly content: string
  readonly comments: ReadonlyArray<Comment>
}
export const Comment: Schema.Codec<Comment> = Schema.Struct({
  id: Schema.Number,
  user: Schema.optional(Schema.String),
  time_ago: Schema.String,
  content: Schema.String,
  comments: Schema.Array(Schema.suspend(() => Comment)),
})

/** A story with its thread; Ask HN posts carry their text in `content`. */
export const Item = Schema.Struct({
  ...Story.fields,
  content: Schema.optionalKey(Schema.String),
  comments: Schema.Array(Comment),
})
export type Item = typeof Item.Type

export const User = Schema.Struct({
  id: Schema.String,
  /** Seconds since the epoch. */
  created: Schema.Number,
  karma: Schema.Number,
  /** HN's HTML. */
  about: Schema.optionalKey(Schema.String),
})
export type User = typeof User.Type

/** The API could not be reached, answered with an error status, or sent what the Schemas refuse. */
export class HnUnavailable extends Schema.TaggedError<HnUnavailable>()(
  "HnUnavailable",
  { url: Schema.String, reason: Schema.String },
) {}

export class ItemNotFound extends Schema.TaggedError<ItemNotFound>()(
  "ItemNotFound",
  { id: Schema.Number },
) {}

export class UserNotFound extends Schema.TaggedError<UserNotFound>()(
  "UserNotFound",
  { id: Schema.String },
) {}

/** node-hnapi answers an unknown item with 200 and this body. */
const ItemOrMissing = Schema.Union([
  Item,
  Schema.Struct({ error: Schema.String }),
])

export const storiesUrl = (feed: Feed, page: number) =>
  `https://node-hnapi.herokuapp.com/${feedPath[feed]}?page=${page}`
export const itemUrl = (id: number) =>
  `https://node-hnapi.herokuapp.com/item/${id}`
export const userUrl = (id: string) =>
  `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(id)}.json`

export class HackerNews extends Context.Service<
  HackerNews,
  {
    readonly stories: (
      feed: Feed,
      page: number,
    ) => Effect.Effect<ReadonlyArray<Story>, HnUnavailable>
    readonly item: (
      id: number,
    ) => Effect.Effect<Item, HnUnavailable | ItemNotFound>
    readonly user: (
      id: string,
    ) => Effect.Effect<User, HnUnavailable | UserNotFound>
  }
>()("hackernews/HackerNews") {
  /** The API over the current `HttpClient`: `FetchHttpClient.layer` in the app, fixtures in tests. */
  static readonly layer = Layer.effect(
    HackerNews,
    Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.acceptJson),
        HttpClient.filterStatusOk,
      )
      const getJson = <
        S extends Schema.Top & { readonly DecodingServices: never },
      >(
        url: string,
        schema: S,
      ) =>
        client.get(url).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
          Effect.mapError(
            (error) => new HnUnavailable({ url, reason: error.message }),
          ),
        )
      return HackerNews.of({
        stories: Effect.fn("HackerNews.stories")(function* (feed, page) {
          return yield* getJson(storiesUrl(feed, page), Stories)
        }),
        item: Effect.fn("HackerNews.item")(function* (id) {
          const item = yield* getJson(itemUrl(id), ItemOrMissing)
          if ("error" in item) return yield* new ItemNotFound({ id })
          return item
        }),
        user: Effect.fn("HackerNews.user")(function* (id) {
          const user = yield* getJson(userUrl(id), Schema.NullOr(User))
          if (user === null) return yield* new UserNotFound({ id })
          return user
        }),
      })
    }),
  )
}
