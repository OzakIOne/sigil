import { Context, Deferred, Effect, Layer, Option, Scope } from "effect"
import { HttpServerResponse } from "effect/http"
import { Reactivity } from "effect/reactivity"
import {
  SIGIL_DATA_NOT_SENT,
  SIGIL_NO_APP_MARKER,
  SigilError,
} from "../diagnostics/codes.ts"
import { diagnose } from "../diagnostics/index.ts"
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
  ServerRender,
  stateId,
} from "../router/router.ts"
import { renderToString } from "../tree/host.ts"
import { CapturedKeys, Live } from "./live.ts"

/**
 * Server rendering of a routed app: the router runs the navigation of the
 * request's URL as it would in the browser, then the page is rendered to
 * HTML with the state the browser starts from (`start` hydrates it), so the
 * first load runs no loader twice; later navigations stay in the browser.
 * The server shows no pending UI: a navigation waits for its loaders.
 * Time is the Effect `Clock`: under `TestClock`, a loader that sleeps waits
 * until the test moves the clock (a scene's server render, or
 * `TestClock.adjust`).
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

export type ServerServices<Pages extends ReadonlyArray<Page<unknown>>> =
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
        Effect.provideService(ServerRender, true),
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
      // `RouterView()` with the router as a service: the view `start` hydrates.
      const html = yield* renderToString(RouterView()).pipe(
        Effect.provideService(Router, router),
      )
      for (const match of router.matches())
        if (
          match.route.options.schema === undefined &&
          match.status.peek() === "success" &&
          match.data.peek() !== undefined
        )
          yield* diagnose(SIGIL_DATA_NOT_SENT, {
            where: `route "${match.route.fullPath}", rendered at ${href}`,
          })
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

/** The state as a script element for the page's HTML; the browser's router starts from it. */
export const stateScript = (state: RouterState): string =>
  `<script type="application/json" id="${stateId}">${JSON.stringify(
    state,
  ).replace(/</g, "\\u003c")}</script>`

const escapeText = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** `template` with the page in it: its HTML at `<!--app-->`, its state before `</body>`, its title in `<title>`. */
const fill = (template: string, page: Rendered, href: string): string => {
  if (!template.includes("<!--app-->"))
    throw new SigilError(SIGIL_NO_APP_MARKER, `renderDocument at ${href}`)
  // Functions as replacements, so `$&` in the page stays as it is.
  let html = template.replace("<!--app-->", () => page.html)
  const script = stateScript(page.state)
  html = html.includes("</body>")
    ? html.replace("</body>", () => `${script}</body>`)
    : html + script
  if (page.title === undefined) return html
  const title = `<title>${escapeText(page.title)}</title>`
  if (/<title>[\s\S]*?<\/title>/.test(html))
    return html.replace(/<title>[\s\S]*?<\/title>/, () => title)
  return html.includes("</head>")
    ? html.replace("</head>", () => `${title}</head>`)
    : title + html
}

/**
 * The response to a page request: the app rendered at `href` (`renderPage`)
 * inside `template`, the app's `index.html`. The page's HTML goes at the
 * `<!--app-->` marker (inside the app's container), the state the browser
 * starts from before `</body>`, and the last route title, escaped, in
 * `<title>`. A redirect is a 302 to its location; a URL nothing matches, or a
 * `NotFound`, is the not-found page with a 404; a failed loader its error page
 * with a 500. With `@sigil/vite`'s `server` option, `template` is
 * `virtual:sigil/template` (Vite's `index.html`, with its asset tags).
 */
export const renderDocument = <
  const Pages extends ReadonlyArray<Page<unknown>>,
>(
  href: string,
  options: RouterOptions<Pages> & { readonly template: string },
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  never,
  ServerServices<Pages>
> =>
  Effect.map(renderPage(href, options), (page) =>
    page.location !== undefined
      ? HttpServerResponse.redirect(page.location, { status: page.status })
      : HttpServerResponse.text(fill(options.template, page, href), {
          status: page.status,
          contentType: "text/html; charset=utf-8",
        }),
  )

/**
 * Runs a write, then the loaders at `href` (the page the browser shows) whose
 * reactivity keys the write invalidated, and returns both: the browser
 * applies the state with `router.apply`, so it gets the new data in the same
 * response instead of reloading. Needs `Live`, whose `Reactivity` collects
 * the keys. Without `href`, or when the write invalidated nothing, no loader
 * runs and the state carries only the keys.
 */
export const singleFlight = <
  A,
  E,
  R,
  const Pages extends ReadonlyArray<Page<unknown>>,
>(
  write: Effect.Effect<A, E, R>,
  options: RouterOptions<Pages> & { readonly href: string | undefined },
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
    const href = options.href
    const state =
      href === undefined || invalidated.length === 0
        ? { matches: [] }
        : yield* Effect.scoped(
            Effect.gen(function* () {
              const { router, redirect } = yield* settle(href, options)
              return redirect === undefined
                ? yield* router.dehydrate(invalidated)
                : { matches: [] }
            }),
          )
    return { value, state: { ...state, keys: invalidated } }
  }) as Effect.Effect<
    { readonly value: A; readonly state: RouterState },
    E,
    R | ServerServices<Pages> | Live
  >
