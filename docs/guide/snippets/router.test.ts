import { it } from "@effect/vitest"
import { Context, Data, Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { expect } from "vitest"
import { h } from "sigil/dom"
import { component } from "sigil/render"
import { Link, Outlet, Route, Router, RouterView } from "sigil/router"
import { role, Scene, text } from "sigil/test"

class Locale extends Context.Service<Locale, { readonly notFound: string }>()(
  "guide/Locale",
) {}

// A fallback reads services like a page: Router.layer requires Locale.
const NotFound = component(() =>
  Effect.gen(function* () {
    const locale = yield* Locale
    const router = yield* Router
    return h.p(() => `${locale.notFound}: ${router.location().pathname}`)
  }),
)

const rootRoute = Route.root<{ readonly user: string | undefined }>({
  notFoundComponent: () => h.p("Not found"),
})

const postsRoute = Route.make(rootRoute, {
  path: "posts",
  search: {
    page: Route.withDefault(Schema.Int, 1),
  },
  // Kept in links and navigations to the posts pages that leave it out.
  retain: ["page"],
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ deps }) =>
    Effect.succeed([`post ${deps.page}a`, `post ${deps.page}b`]),
  // Shown for a missing post, inside the posts page.
  notFoundComponent: NotFound,
})

const postRoute = Route.make(postsRoute, {
  path: ":id",
  params: { id: Schema.FiniteFromString },
  beforeLoad: ({ context }) =>
    context.user === undefined
      ? Effect.fail(Route.redirect(loginRoute))
      : Effect.succeed({ reader: context.user }),
  loader: ({ params }) =>
    params.id > 100
      ? Effect.fail(Route.notFound())
      : Effect.succeed({ title: `Post ${params.id}` }),
})

const loginRoute = Route.make(rootRoute, { path: "login" })

class Offline extends Data.TaggedError("Offline")<{
  readonly retryIn: number
}> {}

let online = false
const statsRoute = Route.make(rootRoute, {
  path: "stats",
  loader: () =>
    online
      ? Effect.succeed({ views: 12 })
      : Effect.fail(new Offline({ retryIn: 5 })),
  // Not waited for: starts beside the loader, read as an AsyncResult.
  defer: () => ({
    referrers: Effect.as(Effect.sleep(1000), ["search", "mail"]),
  }),
})

const pages = [
  Route.page(rootRoute, () =>
    h.div(h.nav(Link({ to: postsRoute, children: "Posts" })), Outlet()),
  ),
  Route.page(postsRoute, (match) =>
    h.section(
      h.p(() => match.data().join(", ")),
      Outlet(),
    ),
  ),
  Route.page(postRoute, (match) =>
    h.h1(() => `${match.data().title}, read by ${match.context().reader}`),
  ),
  Route.page(loginRoute, () => h.p("Sign in")),
  Route.page(
    statsRoute,
    (match) =>
      h.section(
        h.p(() => `${match.data().views} views`),
        h.p(() =>
          AsyncResult.match(match.data().referrers(), {
            onInitial: () => "referrers: loading",
            onFailure: () => "referrers: failed",
            onSuccess: ({ value }) => `referrers: ${value.join(", ")}`,
          }),
        ),
      ),
    {
      // `error` is the route's typed failure: here `Offline`.
      error: ({ error, reset }) =>
        h.button({ onClick: reset }, `Offline, retry in ${error.retryIn}s`),
    },
  ),
]

const locale = Layer.succeed(Locale, Locale.of({ notFound: "Missing" }))

const app = (url: string, user?: string) =>
  Scene.make(RouterView(), {
    url,
    layers: [
      locale,
      Router.layer({ root: rootRoute, pages, context: { user } }),
    ],
  })

it.effect("nested routes render inside their layout's Outlet", () =>
  Effect.gen(function* () {
    const scene = yield* app("/posts/7?page=2", "ada")
    yield* scene.expect(role("heading")).toHaveText("Post 7, read by ada")
    yield* scene.expect(text(/^post 2a/)).toBeVisible
    expect(postRoute.href({ params: { id: 7 }, search: { page: 1 } })).toBe(
      "/posts/7",
    )
  }).pipe(Effect.scoped),
)

it.effect("a retained search field stays in links below its route", () =>
  Effect.gen(function* () {
    const scene = yield* app("/posts/7?page=2", "ada")
    yield* scene.run(
      Effect.flatMap(Router, (router) =>
        router.navigate(postRoute, { params: { id: 3 } }),
      ),
    )
    yield* scene.expectUrl("/posts/3?page=2")
  }).pipe(Effect.scoped),
)

it.effect(
  "a missing post shows the nearest notFoundComponent, with its services",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/posts/404", "ada")
      yield* scene.expect(text(/^post 1a/)).toBeVisible
      yield* scene.expect(text(/^Missing/)).toHaveText("Missing: /posts/404")
    }).pipe(Effect.scoped),
)

it.effect("beforeLoad redirects", () =>
  Effect.gen(function* () {
    const scene = yield* app("/posts/7")
    yield* scene.expectUrl("/login")
  }).pipe(Effect.scoped),
)

it.effect("navigate takes a route; a URL from outside is parsed first", () =>
  Effect.gen(function* () {
    const scene = yield* app("/login", "ada")
    yield* scene.run(
      Effect.gen(function* () {
        const router = yield* Router
        yield* router.navigate(postRoute, { params: { id: 3 } })
        // A URL from a search param or an agent: a route of the app, or None.
        const back = router.parse("/posts/7?page=2")
        if (Option.isSome(back))
          yield* router.navigate(back.value.route, back.value)
      }),
    )
    yield* scene.expectUrl("/posts/7?page=2")
  }).pipe(Effect.scoped),
)

it.effect(
  "a page's error shows its route's typed failure; deferred data comes later",
  () =>
    Effect.gen(function* () {
      online = false
      const scene = yield* app("/stats")
      online = true
      yield* scene.click(role("button", { name: "Offline, retry in 5s" }))
      yield* scene.expect(text("12 views")).toBeVisible
      yield* scene.expect(text(/^referrers/)).toHaveText("referrers: loading")
      yield* scene.advance(1000)
      yield* scene
        .expect(text(/^referrers/))
        .toHaveText("referrers: search, mail")
    }).pipe(Effect.scoped),
)
