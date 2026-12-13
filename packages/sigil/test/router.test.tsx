import {
  Cause,
  Data,
  DateTime,
  Effect,
  Exit,
  Latch,
  Schema,
  Scope,
} from "effect"
import { Reactivity } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { it } from "@effect/vitest"
import { afterEach, describe, expect } from "vitest"
import { provideService, render } from "sigil/dom"
import { History, Link, Outlet, Route, Router, RouterView } from "sigil/router"
import { role, Scene, text } from "sigil/test"

const calls: Record<string, number> = {}
const count = (name: string) => {
  calls[name] = (calls[name] ?? 0) + 1
}
const interrupted: Array<string> = []

const rootRoute = Route.root<{ readonly user: string | undefined }>({
  notFoundComponent: () => <p>nothing here</p>,
  pendingComponent: () => <p>loading…</p>,
})

export const indexRoute = Route.make(rootRoute, { path: "/" })

const postsRoute = Route.make(rootRoute, {
  path: "posts",
  loader: () =>
    Effect.sync(() => {
      count("posts")
      return ["first", "second"]
    }),
})

export const postsIndexRoute = Route.make(postsRoute, { path: "/" })

const postRoute = Route.make(postsRoute, {
  path: ":id",
  params: { id: Schema.FiniteFromString },
  loader: Effect.fnUntraced(function* ({ params }) {
    count(`post ${params.id}`)
    yield* Effect.sleep(params.id === 99 ? 200 : 5).pipe(
      Effect.onInterrupt(() =>
        Effect.sync(() => interrupted.push(`post ${params.id}`)),
      ),
    )
    return { title: `Post ${params.id}` }
  }),
})

const searchRoute = Route.make(rootRoute, {
  path: "search",
  search: {
    q: Schema.optional(Schema.String),
    page: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
  },
})

export const adminRoute = Route.make(rootRoute, {
  path: "admin",
  beforeLoad: ({ context }) =>
    context.user === undefined
      ? Effect.fail(Route.redirect(loginRoute.href()))
      : Effect.succeed({ user: context.user }),
})

const loginRoute = Route.make(rootRoute, { path: "login" })

const slowRoute = Route.make(rootRoute, {
  path: "slow",
  pendingMs: 20,
  pendingMinMs: 30,
  loader: () => Effect.sleep(60).pipe(Effect.as("done")),
})

const pages = [
  Route.page(rootRoute, () => (
    <div>
      <nav>shell</nav>
      <Outlet />
    </div>
  )),
  Route.page(indexRoute, () => <p>home</p>),
  Route.page(postsRoute, (posts) => (
    <section>
      <ul>{() => posts.data().join(",")}</ul>
      <Outlet />
    </section>
  )),
  Route.page(postsIndexRoute, () => <p>pick one</p>),
  Route.page(postRoute, (post) => <h1>{() => post.data().title}</h1>),
  Route.page(searchRoute, (match) => (
    <p>{() => `q=${match.search().q ?? ""} page=${match.search().page}`}</p>
  )),
  Route.page(adminRoute, () => <p>admin</p>),
  Route.page(loginRoute, () => <p>login</p>),
  Route.page(slowRoute, (slow) => <p>{() => slow.data()}</p>),
] as const

const setup = (url: string, user?: string) => {
  const scope = Scope.makeUnsafe()
  const container = document.createElement("div")
  const { router, history } = Effect.runSync(
    Effect.gen(function* () {
      const router = yield* Router.make({
        root: rootRoute,
        pages,
        context: { user },
      })
      yield* render(RouterView(), container).pipe(
        Effect.provideService(Router, router),
      )
      return { router, history: yield* History }
    }).pipe(
      Effect.provide([History.layerMemory(url), Reactivity.layer]),
      Scope.provide(scope),
    ),
  )
  cleanups.push(() => Effect.runSync(Scope.close(scope, Exit.void)))
  return { router, history, container, settled: router.settled }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  for (const key of Object.keys(calls)) delete calls[key]
  interrupted.length = 0
})

/** The router's app at `url`, as a user sees it. */
const app = (url: string, user?: string) =>
  Scene.make(RouterView(), {
    url,
    layers: [Router.layer({ root: rootRoute, pages, context: { user } })],
  })

describe("router", () => {
  it.effect("renders nested layouts with their loader data", () =>
    Effect.gen(function* () {
      const scene = yield* app("/posts/1")
      expect(scene.root.textContent).toBe("shellfirst,secondPost 1")
    }).pipe(Effect.scoped),
  )

  it.effect("keeps a layout's match and data when only the child changes", () =>
    Effect.gen(function* () {
      const scene = yield* app("/posts/1")
      yield* scene.expect(role("heading")).toHaveText("Post 1")
      const list = scene.root.querySelector("ul")
      yield* scene.navigate(postRoute.href({ params: { id: 2 } }))
      yield* scene.expect(role("heading")).toHaveText("Post 2")
      expect(scene.root.querySelector("ul")).toBe(list)
      expect(calls["posts"]).toBe(1)
    }).pipe(Effect.scoped),
  )

  it.effect("redirects from beforeLoad", () =>
    Effect.gen(function* () {
      const scene = yield* app("/admin")
      yield* scene.expectUrl("/login")
      yield* scene.expect(text("login")).toBeVisible
    }).pipe(Effect.scoped),
  )

  it.effect("passes beforeLoad context down when allowed", () =>
    Effect.gen(function* () {
      const scene = yield* app("/admin", "ann")
      yield* scene.expect(text("admin")).toBeVisible
    }).pipe(Effect.scoped),
  )

  it.effect("decodes search with defaults and drops invalid values", () =>
    Effect.gen(function* () {
      const scene = yield* app("/search?q=cats&page=oops")
      yield* scene.expect(text(/^q=/)).toHaveText("q=cats page=1")
      expect(searchRoute.href({ search: { q: "dogs", page: 1 } })).toBe(
        "/search?q=dogs",
      )
      expect(searchRoute.href({ search: { page: 3 } })).toBe("/search?page=3")
    }).pipe(Effect.scoped),
  )

  it.live("loads a preloaded route once when it is clicked", () =>
    Effect.gen(function* () {
      const { container, router, settled } = setup("/")
      yield* settled
      const link = document.createElement("div")
      container.append(link)
      yield* render(
        provideService(
          Link({ to: postRoute, params: { id: 7 }, children: "seven" }),
          Router,
          router,
        ),
        link,
      ).pipe(Scope.provide(yield* Scope.make()))
      router.preload(postRoute.href({ params: { id: 7 } }))
      yield* Effect.sleep(router.defaults.preloadDelay + 30)
      expect(calls["post 7"]).toBe(1)
      yield* router.navigate("/posts/7")
      yield* settled
      expect(container.querySelector("h1")?.textContent).toBe("Post 7")
      expect(calls["post 7"]).toBe(1)
    }),
  )

  it.live("interrupts the loader of a navigation that was superseded", () =>
    Effect.gen(function* () {
      const { container, router, settled } = setup("/")
      yield* settled
      yield* router.navigate("/posts/99")
      yield* Effect.sleep(20)
      yield* router.navigate("/posts/3")
      yield* settled
      expect(interrupted).toEqual(["post 99"])
      expect(container.querySelector("h1")?.textContent).toBe("Post 3")
    }),
  )

  it.live(
    "a superseded navigation never commits, even when its route was preloaded",
    () =>
      Effect.gen(function* () {
        const { container, router, settled } = setup("/")
        yield* settled
        router.preload("/posts/99")
        yield* Effect.sleep(router.defaults.preloadDelay + 10)
        yield* router.navigate("/posts/99")
        yield* Effect.sleep(20)
        yield* router.navigate("/posts/3")
        yield* settled
        expect(container.querySelector("h1")?.textContent).toBe("Post 3")
        yield* Effect.sleep(250)
        expect(container.querySelector("h1")?.textContent).toBe("Post 3")
      }),
  )

  it.live("shows the pending component after pendingMs, then the page", () =>
    Effect.gen(function* () {
      const { container, router, settled } = setup("/")
      yield* settled
      yield* router.navigate("/slow")
      yield* Effect.sleep(5)
      expect(container.textContent).toContain("home")
      yield* Effect.sleep(30)
      expect(container.textContent).toContain("loading…")
      yield* settled
      expect(container.textContent).toContain("done")
    }),
  )

  it.effect("renders the nearest notFound component for an unknown URL", () =>
    Effect.gen(function* () {
      const scene = yield* app("/nope")
      expect(scene.root.textContent).toBe("shellnothing here")
    }).pipe(Effect.scoped),
  )

  it.effect(
    "a param that doesn't decode renders notFound, not a page with NaN",
    () =>
      Effect.gen(function* () {
        const scene = yield* app("/posts/abc")
        expect(scene.root.textContent).toBe("shellnothing here")
      }).pipe(Effect.scoped),
  )

  it("a Link to a route with params requires them", () => {
    // @ts-expect-error `params` is required for /posts/:id
    void Link({ to: postRoute, children: "x" })
    void Link({ to: postRoute, params: { id: 1 }, children: "x" })
    void Link({ to: postsRoute, children: "x" })
  })

  it.live("marks the active link", () =>
    Effect.gen(function* () {
      const { container, router, settled } = setup("/posts/1")
      yield* settled
      const holder = document.createElement("div")
      container.append(holder)
      yield* render(
        provideService(
          Link({ to: postsRoute, children: "posts" }),
          Router,
          router,
        ),
        holder,
      ).pipe(Scope.provide(yield* Scope.make()))
      expect(holder.querySelector("a")?.getAttribute("data-status")).toBe(
        "active",
      )
      expect(holder.querySelector("a")?.getAttribute("aria-current")).toBe(null)
    }),
  )
})

class Boom extends Data.TaggedError("Boom")<{ readonly reason: string }> {}

describe("router lifetime, errors, links and traces", () => {
  it.live("closing the router Scope interrupts a preload's loader", () =>
    Effect.gen(function* () {
      const log: Array<string> = []
      const started = yield* Latch.make(false)
      const root = Route.root()
      const slow = Route.make(root, {
        path: "slow",
        loader: () =>
          Effect.andThen(started.open, Effect.sleep(60)).pipe(
            Effect.andThen(Effect.sync(() => log.push("loaded"))),
            Effect.onInterrupt(() =>
              Effect.sync(() => log.push("interrupted")),
            ),
          ),
      })
      const scope = yield* Scope.make()
      const router = yield* Router.make({
        root,
        pages: [Route.page(slow, () => "slow")],
        defaults: { preloadDelay: 0 },
      }).pipe(
        Effect.provide([History.layerMemory("/"), Reactivity.layer]),
        Scope.provide(scope),
      )
      router.preload("/slow")
      yield* started.await
      yield* Scope.close(scope, Exit.void)
      expect(log).toEqual(["interrupted"])
      yield* Effect.sleep(80)
      expect(log).toEqual(["interrupted"])
    }),
  )

  it.effect("a preload waits preloadDelay on the app's Clock", () =>
    Effect.gen(function* () {
      let loads = 0
      const root = Route.root()
      const item = Route.make(root, {
        path: "item",
        loader: () => Effect.sync(() => ++loads),
      })
      const router = yield* Router.make({
        root,
        pages: [Route.page(item, () => "item")],
        defaults: { preloadDelay: 50 },
      }).pipe(Effect.provide([History.layerMemory("/"), Reactivity.layer]))
      yield* router.settled
      router.preload("/item")
      yield* TestClock.adjust(49)
      expect(loads).toBe(0)
      yield* TestClock.adjust(1)
      expect(loads).toBe(1)
    }).pipe(Effect.scoped),
  )

  it.live(
    "an error component receives the Cause, typed failures apart from defects",
    () =>
      Effect.gen(function* () {
        const root = Route.root({
          errorComponent: ({ cause }) => {
            const error = Cause.findErrorOption(cause)
            return error._tag === "Some"
              ? `failed: ${(error.value as Boom)._tag} ${(error.value as Boom).reason}`
              : Cause.hasDies(cause)
                ? "defect"
                : "other"
          },
        })
        const failing = Route.make(root, {
          path: "failing",
          loader: () => Effect.fail(new Boom({ reason: "no disk" })),
        })
        const dying = Route.make(root, {
          path: "dying",
          loader: () => Effect.die("bug"),
        })
        const container = document.createElement("div")
        const scope = yield* Scope.make()
        const router = yield* Effect.gen(function* () {
          const router = yield* Router.make({
            root,
            pages: [
              Route.page(failing, () => "never"),
              Route.page(dying, () => "never"),
            ],
          })
          yield* render(RouterView(), container).pipe(
            Effect.provideService(Router, router),
          )
          return router
        }).pipe(
          Effect.provide([History.layerMemory("/failing"), Reactivity.layer]),
          Scope.provide(scope),
        )
        yield* router.settled
        expect(container.textContent).toBe("failed: Boom no disk")
        yield* router.navigate("/dying")
        yield* router.settled
        expect(container.textContent).toBe("defect")
        yield* Scope.close(scope, Exit.void)
      }),
  )

  it.live("href encodes params and search with their Schema", () =>
    Effect.gen(function* () {
      const root = Route.root()
      const day = Route.make(root, {
        path: "day/:at",
        params: { at: Schema.DateTimeUtcFromString },
        search: { until: Schema.optional(Schema.DateTimeUtcFromString) },
      })
      const at = DateTime.makeUnsafe("2026-12-11T00:00:00Z")
      const until = DateTime.makeUnsafe("2026-12-12T00:00:00Z")
      const href = day.href({ params: { at }, search: { until } })
      expect(href).toBe(
        "/day/2026-12-11T00%3A00%3A00.000Z?until=2026-12-12T00%3A00%3A00.000Z",
      )
      const container = document.createElement("div")
      const scope = yield* Scope.make()
      const router = yield* Effect.gen(function* () {
        const router = yield* Router.make({
          root,
          pages: [
            Route.page(
              day,
              (match) => () =>
                `${DateTime.formatIso(match.params.at)} ${match.search().until === undefined ? "none" : DateTime.formatIso(match.search().until!)}`,
            ),
          ],
        })
        yield* render(RouterView(), container).pipe(
          Effect.provideService(Router, router),
        )
        return router
      }).pipe(
        Effect.provide([History.layerMemory(href), Reactivity.layer]),
        Scope.provide(scope),
      )
      yield* router.settled
      expect(container.textContent).toBe(
        "2026-12-11T00:00:00.000Z 2026-12-12T00:00:00.000Z",
      )
      yield* Scope.close(scope, Exit.void)
    }),
  )

  it.live(
    "a navigation is traced: loaders run in spans under sigil.navigate",
    () =>
      Effect.gen(function* () {
        const spans: Array<string> = []
        const root = Route.root()
        const traced = Route.make(root, {
          path: "traced",
          loader: Effect.fnUntraced(function* () {
            const span = yield* Effect.currentSpan
            const parent =
              span.parent._tag === "Some" ? span.parent.value : undefined
            spans.push(
              span.name,
              parent?._tag === "Span" ? parent.name : "none",
            )
          }),
        })
        const scope = yield* Scope.make()
        const router = yield* Router.make({
          root,
          pages: [Route.page(traced, () => "traced")],
        }).pipe(
          Effect.provide([History.layerMemory("/traced"), Reactivity.layer]),
          Scope.provide(scope),
        )
        yield* router.settled
        expect(spans).toEqual(["sigil.loader", "sigil.navigate"])
        yield* Scope.close(scope, Exit.void)
      }),
  )

  it.live("navigate is an Effect that starts the navigation", () =>
    Effect.gen(function* () {
      const { container, router, settled } = setup("/posts/1")
      yield* settled
      yield* router.navigate(postRoute.href({ params: { id: 2 } }))
      yield* settled
      expect(container.querySelector("h1")?.textContent).toBe("Post 2")
    }),
  )

  it.live(
    "the browser history removes its popstate listener when the app closes",
    () =>
      Effect.gen(function* () {
        const added: Array<string> = []
        const removed: Array<string> = []
        const add = window.addEventListener.bind(window)
        const remove = window.removeEventListener.bind(window)
        window.addEventListener = (
          type: string,
          listener: EventListenerOrEventListenerObject,
        ) => {
          added.push(type)
          add(type, listener)
        }
        window.removeEventListener = (
          type: string,
          listener: EventListenerOrEventListenerObject,
        ) => {
          removed.push(type)
          remove(type, listener)
        }
        const root = Route.root()
        const index = Route.make(root, { path: "/" })
        yield* Effect.scoped(
          Effect.gen(function* () {
            const router = yield* Router.make({
              root,
              pages: [Route.page(index, () => "index")],
            })
            yield* router.settled
          }).pipe(Effect.provide([History.layerBrowser, Reactivity.layer])),
        ).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              window.addEventListener = add
              window.removeEventListener = remove
            }),
          ),
        )
        expect(added.filter((type) => type === "popstate")).toHaveLength(1)
        expect(removed.filter((type) => type === "popstate")).toHaveLength(1)
      }),
  )
})
