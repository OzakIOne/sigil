import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { h, render } from "sigil/dom"
import { History, Link, Outlet, Route, Router, RouterView } from "sigil/router"

const rootRoute = Route.root<{ readonly user: string | undefined }>({
  notFoundComponent: () => h.p("Not found"),
})

const postsRoute = Route.make(rootRoute, {
  path: "posts",
  search: {
    page: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
  },
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ deps }) =>
    Effect.succeed([`post ${deps.page}a`, `post ${deps.page}b`]),
})

const postRoute = Route.make(postsRoute, {
  path: ":id",
  params: { id: Schema.NumberFromString },
  beforeLoad: ({ context }) =>
    context.user === undefined
      ? Effect.fail(Route.redirect(loginRoute.href()))
      : Effect.succeed({ reader: context.user }),
  loader: ({ params }) => Effect.succeed({ title: `Post ${params.id}` }),
})

const loginRoute = Route.make(rootRoute, { path: "login" })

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
]

const app = (url: string, user?: string) =>
  Effect.gen(function* () {
    const router = yield* Router.make({
      root: rootRoute,
      pages,
      context: { user },
    })
    const container = document.createElement("div")
    yield* render(RouterView(), container).pipe(
      Effect.provideService(Router, router),
    )
    yield* router.settled
    return { container, history: yield* History, router }
  }).pipe(Effect.provide([History.layerMemory(url), Reactivity.layer]))

it.live("nested routes render inside their layout's Outlet", () =>
  Effect.gen(function* () {
    const { container } = yield* app("/posts/7?page=2", "ada")
    expect(container.textContent).toBe(
      "Postspost 2a, post 2bPost 7, read by ada",
    )
    expect(postRoute.href({ params: { id: 7 }, search: { page: 1 } })).toBe(
      "/posts/7",
    )
  }).pipe(Effect.scoped),
)

it.live("beforeLoad redirects", () =>
  Effect.gen(function* () {
    const { history, router } = yield* app("/posts/7")
    yield* router.settled
    expect(history.location().pathname).toBe("/login")
  }).pipe(Effect.scoped),
)
