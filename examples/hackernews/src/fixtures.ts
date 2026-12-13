import { Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import {
  type Comment,
  HackerNews,
  type Item,
  itemUrl,
  type Story,
  storiesUrl,
  type User,
  userUrl,
} from "./Hn.ts"

/**
 * The HN API as fixtures, for tests: an `HttpClient` that answers the URLs
 * `HackerNews` asks for with fixed JSON, after a fixed latency (the tests'
 * `TestClock` moves it), so the whole chain (service, Schemas, loaders,
 * pages) runs without the network.
 */

const story = (
  id: number,
  title: string,
  extra: Partial<Story> = {},
): Story => ({
  id,
  title,
  points: 100 - (id % 100),
  user: "alice",
  time_ago: "3 hours ago",
  comments_count: 0,
  type: "link",
  url: `https://example.com/${id}`,
  domain: "example.com",
  ...extra,
})

export const launch = story(101, "Sigil ships a Hacker News clone", {
  comments_count: 5,
  user: "alice",
})
/** An Ask HN post: its `url` is the thread, and it has no site. */
const { domain: _site, ...ask } = story(102, "Ask HN: What are you building?", {
  type: "ask",
  user: "bob",
  url: "item?id=102",
})
export const askStory: Story = ask
export const slowStory = story(103, "A thread that takes two seconds")
export const jobStory = story(104, "Sigil Labs is hiring", {
  type: "job",
  points: null,
  user: null,
})

/** The top feed: 30 stories on page 1 (so there is a page 2), 3 on page 2. */
const topPage1 = [
  launch,
  askStory,
  slowStory,
  ...Array.from({ length: 27 }, (_, i) => story(200 + i, `Story ${i + 4}`)),
]
const topPage2 = [1, 2, 3].map((i) => story(300 + i, `Older story ${i}`))

const comment = (
  id: number,
  user: string | undefined,
  content: string,
  comments: ReadonlyArray<Comment> = [],
): Comment => ({
  id,
  ...(user === undefined ? {} : { user }),
  time_ago: "2 hours ago",
  content,
  comments,
})

const launchItem: Item = {
  ...launch,
  comments: [
    comment(
      1,
      "carol",
      "<p>Fine-grained updates <i>and</i> machines.<p>How big is it?",
      [
        comment(2, "dave", "<p>About 50 kB &amp; no VDOM.", [
          comment(3, "erin", "<pre><code>  pnpm dev\n</code></pre>Try it."),
        ]),
      ],
    ),
    comment(
      4,
      "frank",
      'See <a href="https://example.com/docs" rel="nofollow">the docs</a>.',
    ),
    comment(5, undefined, "[deleted]"),
  ],
}

const items: ReadonlyMap<number, Item> = new Map([
  [launch.id, launchItem],
  [
    askStory.id,
    {
      ...askStory,
      content: "<p>Share what you are working on this week.",
      comments: [],
    },
  ],
  [slowStory.id, { ...slowStory, comments: [] }],
])

const users: ReadonlyMap<string, User> = new Map([
  [
    "alice",
    {
      id: "alice",
      created: 1_160_418_092,
      karma: 4_242,
      about: 'I write <i>parsers</i>. <a href="https://example.com">site</a>',
    },
  ],
])

/** What each URL answers: a status and a JSON body. */
const route = (url: string, calls: number): readonly [number, unknown] => {
  if (url === storiesUrl("top", 1)) return [200, topPage1]
  if (url === storiesUrl("top", 2)) return [200, topPage2]
  if (url === storiesUrl("new", 1))
    return [200, [story(401, "Brand new"), story(402, "Newer still")]]
  // The show feed fails on its first call: the error page, then its retry.
  if (url === storiesUrl("show", 1))
    return calls === 1
      ? [503, { error: "unavailable" }]
      : [200, [story(501, "Show HN: sigil")]]
  if (url === storiesUrl("ask", 1)) return [200, [askStory]]
  if (url === storiesUrl("job", 1)) return [200, [jobStory]]
  for (const [id, item] of items) if (url === itemUrl(id)) return [200, item]
  if (url.startsWith(itemUrl(0).slice(0, -1)))
    return [200, { error: "Item not found" }]
  for (const [id, user] of users) if (url === userUrl(id)) return [200, user]
  if (url.includes("firebaseio.com")) return [200, null]
  return [404, { error: `no fixture for ${url}` }]
}

/** The status and JSON text of the answer to `url`'s `calls`th request. */
const answer = (url: string, calls: number): readonly [number, string] => {
  const [status, body] = route(url, calls)
  return [status, JSON.stringify(body)]
}

/** The latency of each request: two seconds for the slow thread, 200 ms otherwise. */
const latency = (url: string) => (url === itemUrl(slowStory.id) ? 2_000 : 200)

/** An `HttpClient` that answers from the fixtures and appends each requested URL to `requests`. */
export const fixtureClient = (requests: Array<string> = []) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.gen(function* () {
        const href = url.toString()
        requests.push(href)
        yield* Effect.sleep(latency(href))
        const calls = requests.filter((seen) => seen === href).length
        const [status, body] = answer(href, calls)
        return HttpClientResponse.fromWeb(
          request,
          new Response(body, {
            status,
            headers: { "content-type": "application/json" },
          }),
        )
      }),
    ),
  )

/** `HackerNews` over the fixtures. */
export const fixtureLayer = (requests: Array<string> = []) =>
  HackerNews.layer.pipe(Layer.provide(fixtureClient(requests)))
