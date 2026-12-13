import { Cause, Effect, Option, Schema } from "effect"
import { Route } from "sigil/router"
import { Feed, HackerNews, Item, Stories, User } from "./Hn.ts"
import { styles } from "./styles.ts"

/**
 * The route tree: URLs, how each loads, and the Schema of what it loads (so
 * the server render hands the data to the browser, which then runs no
 * loader for the first page). What each route renders is in `app.tsx`.
 *
 * One feed route, `/:feed?`, as in the sources: an optional param, one of
 * the five feeds, `top` when the URL leaves it out.
 */

/** What a failed loader shows: the API's failure by name, anything else as a bug. */
const describe = (cause: Cause.Cause<unknown>): string =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => "Something went wrong.",
    onSome: (error) =>
      typeof error === "object" &&
      error !== null &&
      "_tag" in error &&
      error._tag === "HnUnavailable"
        ? "Hacker News could not be reached."
        : "Something went wrong.",
  })

export const rootRoute = Route.root({
  meta: () => ({ title: "Hacker News" }),
  // Shown in place of a page whose loaders take longer than `pendingMs`; the old page stays until then.
  pendingComponent: () => (
    <div class={styles.message} role="status">
      Loading…
    </div>
  ),
  errorComponent: ({ cause, reset }) => (
    <div class={styles.message} role="alert">
      <p class={styles.error}>{describe(cause)}</p>
      <button class={styles.button} onClick={reset}>
        Try again
      </button>
    </div>
  ),
  notFoundComponent: () => (
    <div class={styles.message}>
      <h1>Not found</h1>
      <p>There is nothing at this address.</p>
    </div>
  ),
})

/** `?page=`: a positive integer, page 1 when absent or not one (and left out of URLs). */
const pageSearch = {
  page: Route.withDefault(
    Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))),
    1,
  ),
}

const feedTitle: Record<Feed, string> = {
  top: "Top",
  new: "New",
  show: "Show",
  ask: "Ask",
  job: "Jobs",
}

export const feedRoute = Route.make(rootRoute, {
  path: ":feed?",
  params: { feed: Route.withDefault(Feed, "top") },
  search: pageSearch,
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ params, deps }) =>
    HackerNews.use((hn) => hn.stories(params.feed, deps.page)),
  schema: Stories,
  meta: ({ params }) => ({
    title:
      params.feed === "top"
        ? "Hacker News"
        : `${feedTitle[params.feed]} | Hacker News`,
  }),
})

export const storyRoute = Route.make(rootRoute, {
  path: "stories/:id",
  params: {
    id: Schema.FiniteFromString.pipe(
      Schema.check(Schema.isInt(), Schema.isGreaterThan(0)),
    ),
  },
  loader: ({ params }) =>
    HackerNews.use((hn) => hn.item(params.id)).pipe(
      Effect.catchTag("ItemNotFound", () =>
        Effect.fail(Route.notFound(`No story ${params.id}`)),
      ),
    ),
  schema: Item,
  notFoundComponent: () => (
    <div class={styles.message}>
      <h1>Story not found.</h1>
    </div>
  ),
  meta: ({ data }) =>
    data === undefined ? {} : { title: `${data.title} | Hacker News` },
})

export const userRoute = Route.make(rootRoute, {
  path: "users/:id",
  params: { id: Schema.String },
  loader: ({ params }) =>
    HackerNews.use((hn) => hn.user(params.id)).pipe(
      Effect.catchTag("UserNotFound", () =>
        Effect.fail(Route.notFound(`No user ${params.id}`)),
      ),
    ),
  schema: User,
  notFoundComponent: () => (
    <div class={styles.message}>
      <h1>User not found.</h1>
    </div>
  ),
  meta: ({ params }) => ({ title: `Profile: ${params.id} | Hacker News` }),
})
