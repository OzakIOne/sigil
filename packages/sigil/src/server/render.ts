import { Context, Deferred, Effect, Layer, Option, Scope } from "effect"
import { Reactivity } from "effect/reactivity"
import { provideService } from "../render/scoped.ts"
import { RouterView } from "../router/components.ts"
import { History, type Location } from "../router/history.ts"
import type { Page } from "../router/route.ts"
import {
  type PagesServices,
  Router,
  type RouterOptions,
  type RouterShape,
  type RouterState,
  internalsOf,
  stateId,
} from "../router/router.ts"
import { renderToString } from "../tree/host.ts"
import { CapturedKeys, Live } from "./live.ts"

/**
 * Server rendering of a routed app: the router runs the navigation of the
 * request's URL as it would in the browser, then the page is rendered to
 * HTML with the state the browser starts from (`Router.layer({ state })`), so
 * the first load runs no loader twice; later navigations stay in the browser.
 */

export interface Rendered {
  /** 200, 302 for a redirect, 404 when nothing or a `NotFound` matched, 500 when a loader failed. */
  readonly status: number
  /** Where a redirect goes. */
  readonly location: string | undefined
  /** The body of the app's container; empty for a redirect. */
  readonly html: string
  /** The last route `meta` title. */
  readonly title: string | undefined
  readonly state: RouterState
}

const toLocation = (href: string): Location => {
  const url = new URL(href, "http://sigil.local")
  return {
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    href: `${url.pathname}${url.search}${url.hash}`,
    key: "server",
  }
}

type ServerServices<Pages extends ReadonlyArray<Page<unknown>>> =
  Exclude<PagesServices<Pages>, Scope.Scope | Router> | Reactivity.Reactivity

/**
 * The router at `href` once its navigation is done, or the redirect its
 * navigation asked for: on the server a redirect is a response, not a second
 * navigation.
 */
const settle = <const Pages extends ReadonlyArray<Page<unknown>>>(
  href: string,
  options: RouterOptions<Pages>,
): Effect.Effect<
  { readonly router: RouterShape; readonly redirect: string | undefined },
  never,
  ServerServices<Pages> | Scope.Scope
> =>
  Effect.gen(function* () {
    const redirected = yield* Deferred.make<string>()
    const location = toLocation(href)
    const go = (to: string) =>
      Deferred.doneUnsafe(redirected, Effect.succeed(to))
    const history = History.of({
      location: () => location,
      push: go,
      replace: go,
      back: () => {},
      listen: () => () => {},
    })
    const router = Context.get(
      yield* Layer.build(Router.layer(options)).pipe(
        Effect.provideService(History, history),
      ),
      Router,
    )
    const redirect = yield* Effect.raceFirst(
      Effect.as(router.settled, undefined),
      Deferred.await(redirected),
    )
    return { router, redirect }
  })

/** The HTTP status of a settled navigation. */
const statusOf = (router: RouterShape): number => {
  if (router.notFound()) return 404
  const statuses = router.matches().map((match) => match.status.peek())
  if (statuses.includes("notFound")) return 404
  if (statuses.includes("error")) return 500
  return 200
}

/**
 * Renders the app at `href`: the status, the HTML of `RouterView()`, the
 * title, and the state to embed with `stateScript`. With `Live` provided, the
 * state carries the live channel's id from before the loaders ran, so a page
 * that follows from it misses no write.
 */
export const renderPage = <const Pages extends ReadonlyArray<Page<unknown>>>(
  href: string,
  options: RouterOptions<Pages>,
): Effect.Effect<Rendered, never, ServerServices<Pages>> =>
  Effect.scoped(
    Effect.gen(function* () {
      const live = yield* Effect.serviceOption(Live)
      const liveId = Option.isSome(live)
        ? yield* live.value.lastEventId
        : undefined
      const { router, redirect } = yield* settle(href, options)
      if (redirect !== undefined)
        return {
          status: 302,
          location: redirect,
          html: "",
          title: undefined,
          state: { matches: [], keys: [] },
        }
      // Deferred loader data is not streamed yet: the page is rendered with it.
      yield* internalsOf(router).awaitDeferred
      const html = yield* renderToString(
        provideService(RouterView(), Router, router),
      )
      const state = yield* router.dehydrate()
      return {
        status: statusOf(router),
        location: undefined,
        html,
        title: router
          .meta()
          .flatMap((meta) => (meta.title === undefined ? [] : [meta.title]))
          .at(-1),
        state: liveId === undefined ? state : { ...state, live: liveId },
      }
    }),
  ) as Effect.Effect<Rendered, never, ServerServices<Pages>>

/** The state as a script element for the page's HTML; `Router.readState()` reads it back. */
export const stateScript = (state: RouterState): string =>
  `<script type="application/json" id="${stateId}">${JSON.stringify(
    state,
  ).replace(/</g, "\\u003c")}</script>`

/**
 * Runs a write, then the loaders at `href` (the page the browser shows) whose
 * reactivity keys the write invalidated, and returns both: the browser
 * applies the state with `router.apply`, so it gets the new data in the same
 * response instead of reloading. Needs `Live`, whose `Reactivity` collects
 * the keys.
 */
export const singleFlight = <
  A,
  E,
  R,
  const Pages extends ReadonlyArray<Page<unknown>>,
>(
  write: Effect.Effect<A, E, R>,
  options: RouterOptions<Pages> & { readonly href: string },
): Effect.Effect<
  { readonly value: A; readonly state: RouterState },
  E,
  R | ServerServices<Pages> | Live
> =>
  Effect.gen(function* () {
    yield* Live
    const keys = new Set<string>()
    const value = yield* Effect.provideService(write, CapturedKeys, keys)
    const invalidated = [...keys]
    const state = yield* Effect.scoped(
      Effect.gen(function* () {
        const { router, redirect } = yield* settle(options.href, options)
        return redirect === undefined
          ? yield* router.dehydrate(invalidated)
          : { matches: [], keys: [] }
      }),
    )
    return { value, state: { ...state, keys: invalidated } }
  }) as Effect.Effect<
    { readonly value: A; readonly state: RouterState },
    E,
    R | ServerServices<Pages> | Live
  >
