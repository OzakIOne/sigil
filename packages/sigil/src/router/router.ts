import {
  Cache,
  Cause,
  Clock,
  Context,
  Effect,
  Equal,
  Exit,
  Fiber,
  FiberHandle,
  FiberMap,
  FiberSet,
  Hash,
  Latch,
  Layer,
  Option,
  Predicate,
  Schema,
  Scope,
} from "effect"
import {
  SigilError,
  SIGIL_LOADER_WATERFALL,
  SIGIL_NAVIGATION_FAILED,
  SIGIL_UNCHECKED_LOADER,
} from "../diagnostics/codes.ts"
import { diagnose } from "../diagnostics/index.ts"
import { WebMcp } from "../webmcp/service.ts"
import { note, timed } from "../log/log.ts"
import { Replay } from "../replay/replay.ts"
import { makeRuntime } from "../render/scoped.ts"
import { reporting, Work } from "../test/work.ts"
import type { Runtime } from "../signal/services.ts"
import * as FindMyWay from "effect/http/FindMyWay"
import { AsyncResult, Reactivity } from "effect/reactivity"
import { batch, type Accessor, type Signal, signal } from "../signal/core.ts"
import { History, type HistoryAction, type Location } from "./history.ts"
import {
  type AnyRoute,
  type AnyTypedRoute,
  type HrefArgs,
  type Lazy,
  type Page,
  type AnyPageComponent,
  type Defer,
  type ParamsInOf,
  type Parsed,
  type Redirect,
  type RouteMeta,
  type SearchOf,
} from "./route.ts"
import { type HrefOptions, isDefer, printHref, rawSearch } from "./url.ts"

/**
 * The client router. Matching is FindMyWay, the radix tree under Effect's
 * HttpRouter; a navigation is one Effect: `beforeLoad` serially down the
 * branch (middleware), then every `loader` in parallel (handlers). A newer
 * navigation interrupts the older fiber, which interrupts its loaders. Every
 * fiber (navigations, loaders, preloads, revalidations) belongs to the Scope
 * `Router.layer` runs in, with its services, so closing that Scope stops them
 * all, and `TestClock`, loggers and tracers apply. A navigation is traced as
 * `sigil.navigate`, with a `sigil.beforeLoad` and a `sigil.loader` span per
 * route. A loader with `reactivityKeys` reloads when one of its keys is
 * invalidated through the `Reactivity` service.
 */

export interface Defaults {
  /** Preload on hover and focus. sigil turns this on; TanStack leaves it off. */
  readonly preload: "intent" | false
  readonly preloadDelay: number
  /** How long loaded data is fresh. 0: revalidate in the background on every entry. */
  readonly staleTime: number
  /** How long preloaded data is fresh, so a hover then a click loads once. */
  readonly preloadStaleTime: number
  /** How long unused cache entries are kept. */
  readonly gcTime: number
  /** Keep the old page until this long, then show the pending component. */
  readonly pendingMs: number
  /** Once shown, keep the pending component at least this long (no flash). */
  readonly pendingMinMs: number
  readonly scrollRestoration: boolean
  /** Invalidations within this window reload each match once. */
  readonly reloadDelay: number
  /** A `beforeLoad` slower than this, with loaders waiting below it, logs `SIGIL_LOADER_WATERFALL`. */
  readonly slowBeforeLoadMs: number
}

const defaults: Defaults = {
  preload: "intent",
  preloadDelay: 50,
  staleTime: 0,
  preloadStaleTime: 30_000,
  gcTime: 5 * 60_000,
  pendingMs: 1000,
  pendingMinMs: 500,
  scrollRestoration: true,
  reloadDelay: 32,
  slowBeforeLoadMs: 100,
}

export type MatchStatus = "pending" | "success" | "error" | "notFound"

/** One route of the current branch. Kept by identity while its id stays the same. */
export interface Match {
  /** The cache key: route, own path params and loaderDeps. */
  readonly id: string
  /**
   * Route and own path params: while it stays the same the page is kept, so a
   * loaderDeps change updates the shown page's data in place.
   */
  readonly key: string
  readonly route: AnyRoute
  readonly params: Record<string, unknown>
  readonly search: Signal<Record<string, unknown>>
  readonly context: Signal<Record<string, unknown>>
  readonly data: Signal<unknown>
  readonly status: Signal<MatchStatus>
  /** Why the match failed: its loader's or beforeLoad's typed failures, defects apart. */
  readonly cause: Signal<Cause.Cause<unknown> | undefined>
  readonly component: Signal<AnyPageComponent | undefined>
  /** Background reloads in flight; the data stays shown meanwhile. */
  readonly refreshes: Signal<number>
  /** Why the last background reload failed; the previous data is kept. */
  readonly refreshError: Signal<Cause.Cause<unknown> | undefined>
}

interface CacheEntry {
  readonly data: unknown
  readonly updatedAt: number
  readonly preload: boolean
}

/** A cache key: equal by match id; it carries the load to run on a miss. */
class LoadKey implements Equal.Equal {
  readonly id: string
  readonly route: AnyRoute
  readonly preload: boolean
  readonly load: Effect.Effect<unknown, unknown>
  constructor(
    id: string,
    route: AnyRoute,
    preload: boolean,
    load: Effect.Effect<unknown, unknown>,
  ) {
    this.id = id
    this.route = route
    this.preload = preload
    this.load = load
  }
  [Equal.symbol](that: unknown): boolean {
    return that instanceof LoadKey && that.id === this.id
  }
  [Hash.symbol](): number {
    return Hash.string(this.id)
  }
}

export interface RouterShape {
  readonly location: Accessor<Location>
  readonly matches: Accessor<ReadonlyArray<Match>>
  /** True when no route matched the URL: the deepest Outlet renders the nearest notFoundComponent. */
  readonly notFound: Accessor<boolean>
  /** True while a navigation is loading (the old page is still shown). */
  readonly pending: Accessor<boolean>
  /** Where the navigation that is loading goes; `undefined` when none is. */
  readonly pendingLocation: Accessor<Location | undefined>
  /**
   * Goes to `route`, with its params and search typed by the route:
   * `router.navigate(noteRoute, { params: { id: 2 } })`. A URL from outside
   * the app goes through `parse` first.
   */
  readonly navigate: <T extends AnyTypedRoute>(
    route: T,
    ...options: HrefArgs<
      ParamsInOf<T>,
      SearchOf<T>,
      { readonly replace?: boolean | undefined }
    >
  ) => Effect.Effect<void>
  /**
   * Reads a URL from outside the app (a `redirect` search param, an agent's
   * input): the route it matches with its decoded params and search, or
   * `None` when no route matches, a param does not decode, or it points to
   * another origin.
   */
  readonly parse: (href: string) => Option.Option<Parsed>
  /** Preloads `route` after `preloadDelay` (unless `preload` is off); `cancelPreload` drops a preload still waiting. */
  readonly preload: <T extends AnyTypedRoute>(
    route: T,
    ...options: HrefArgs<ParamsInOf<T>, SearchOf<T>>
  ) => Effect.Effect<void>
  readonly cancelPreload: <T extends AnyTypedRoute>(
    route: T,
    ...options: HrefArgs<ParamsInOf<T>, SearchOf<T>>
  ) => Effect.Effect<void>
  /**
   * Reloads every loader that has reactivity keys, as if all its keys were
   * invalidated: shown matches in place, cached ones on their next visit.
   * For when invalidations may have been missed, such as a lost connection.
   */
  readonly refresh: Effect.Effect<void>
  /**
   * Drops every cached loader result and reruns the current navigation,
   * beforeLoad included. To reload only what a write changed, give loaders
   * `reactivityKeys` and invalidate those keys.
   */
  readonly invalidate: Effect.Effect<void>
  readonly back: Effect.Effect<void>
  readonly meta: Accessor<ReadonlyArray<RouteMeta>>
  /** Succeeds once the current navigation has committed. */
  readonly settled: Effect.Effect<void>
  /**
   * The loader results of the shown matches whose route has a `schema`; with
   * `keys`, only those of matches that read one of them.
   */
  readonly dehydrate: (
    keys?: ReadonlyArray<string>,
  ) => Effect.Effect<RouterState>
  /**
   * Takes loader results from the server: shown matches get the data in
   * place, others keep it in the cache, and `state.keys` are invalidated
   * without reloading the matches the state already carries.
   */
  readonly apply: (state: RouterState) => Effect.Effect<void>
}

/**
 * What the router's own components (`RouterView`, `Outlet`, `Link`) use and
 * apps do not: the runtime pages run with, and synchronous forms of
 * navigating and preloading for event handlers. Each runs its Effect in the
 * router's Scope.
 */
interface Internals {
  /** Runs page bodies with the services the router was given, in its Scope. */
  readonly runtime: Runtime
  readonly go: (href: string, replace: boolean) => void
  readonly preload: (href: string) => void
  readonly cancelPreload: (href: string) => void
  /** `invalidate`, for a route's error component's `reset`. */
  readonly reset: () => void
  /** Waits for the deferred fields (`Route.defer`) of the shown matches: the server renders them. */
  readonly awaitDeferred: Effect.Effect<void>
  /** What `Router.block` registered: each answers whether to stay. */
  readonly blockers: Set<Blocker>
  /** The live channel's id in the server render's state the router started from: `follow` replays from it. */
  readonly servedLive: string | undefined
}

/** A deferred field of shown loader data: its result, and the fiber that loads it. */
interface DeferredField {
  readonly cell: Signal<AsyncResult.AsyncResult<unknown, unknown>>
  readonly fiber: Fiber.Fiber<void> | undefined
}

/** The deferred fields of loader data objects the router made. */
const deferredOf = new WeakMap<object, ReadonlyMap<string, DeferredField>>()

/** The deferred fields of `data`, if the router made it with some. */
const fieldsOf = (
  data: unknown,
): ReadonlyMap<string, DeferredField> | undefined =>
  typeof data === "object" && data !== null ? deferredOf.get(data) : undefined

/** Loader data whose deferred fields are already loaded (seeded from the server). */
const withResults = (
  data: Record<string, unknown>,
  keys: ReadonlyArray<string>,
): Record<string, unknown> => {
  const out: Record<string, unknown> = { ...data }
  const fields = new Map<string, DeferredField>()
  for (const key of keys) {
    const cell = signal<AsyncResult.AsyncResult<unknown, unknown>>(
      AsyncResult.success(data[key]),
    )
    out[key] = () => cell()
    fields.set(key, { cell, fiber: undefined })
  }
  deferredOf.set(out, fields)
  return out
}

/** A navigation blocker: `true` keeps the user where they are. */
export type Blocker = (to: Location) => Effect.Effect<boolean>

const internals = new WeakMap<RouterShape, Internals>()

/** @internal The internals of a router made by `Router.layer`. */
export const internalsOf = (router: RouterShape): Internals => {
  const found = internals.get(router)
  if (found === undefined)
    throw new Error("sigil: this Router was not made by Router.layer")
  return found
}

interface Resolved {
  readonly route: AnyRoute
  readonly branch: ReadonlyArray<AnyRoute>
  readonly params: Record<string, unknown>
  readonly search: Record<string, unknown>
  readonly notFound: boolean
}

/** The base parsed URLs resolve against: a URL with another origin is not the app's. */
const origin = "http://sigil.local"

/** The `Location` of an href inside the app. */
const locationOf = (href: string): Location => {
  const url = new URL(href, origin)
  return {
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    href: `${url.pathname}${url.search}${url.hash}`,
    key: "blocked",
  }
}

const branchOf = (route: AnyRoute): Array<AnyRoute> => {
  const out: Array<AnyRoute> = []
  for (let r: AnyRoute | undefined = route; r !== undefined; r = r.parent)
    out.unshift(r)
  return out
}

const leaves = (
  route: AnyRoute,
  out: Array<AnyRoute> = [],
): Array<AnyRoute> => {
  if (route.children.length === 0) out.push(route)
  for (const child of route.children) leaves(child, out)
  return out
}

const resolveComponent = (
  component: AnyPageComponent | Lazy<AnyPageComponent> | undefined,
) =>
  component === undefined || typeof component === "function"
    ? Effect.succeed(component)
    : reporting(
        { what: "a lazy page's module", outside: true },
        Effect.promise(() => component.load()),
      )

/** The `Redirect` a loader or beforeLoad failed with, found by its tag. */
const redirectOf = (cause: Cause.Cause<unknown>): Redirect | undefined => {
  const error = Cause.findErrorOption(cause)
  return Option.isSome(error) && Predicate.isTagged(error.value, "Redirect")
    ? (error.value as Redirect)
    : undefined
}

const isNotFound = (cause: Cause.Cause<unknown>): boolean => {
  const error = Cause.findErrorOption(cause)
  return Option.isSome(error) && Predicate.isTagged(error.value, "NotFound")
}

/**
 * Loader results sent from the server to the browser: on the first load
 * (embedded in the HTML), and in a single-flight write's response. Each
 * entry is a match id and its loader's data encoded with the route's
 * `schema`; `keys` are reactivity keys the write invalidated; `live` is the
 * live channel's event id when the state was taken.
 */
export const RouterState = Schema.Struct({
  matches: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      data: Schema.Json,
      /** The fields that were deferred (`Route.defer`): the page reads them as resolved results. */
      deferred: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
  keys: Schema.Array(Schema.String),
  live: Schema.optional(Schema.String),
})
export type RouterState = typeof RouterState.Type

/** The id of the script element that carries a server render's state. */
export const stateId = "sigil-state"

/**
 * Set by a server render (`renderPage`, `singleFlight`): a navigation waits
 * for its loaders and commits once, with no pending UI (`pendingMs`,
 * `pendingMinMs`): nobody sees the page until it is done.
 */
export const ServerRender = Context.Reference<boolean>(
  "sigil/router/ServerRender",
  { defaultValue: () => false },
)

const decodeState = Schema.decodeUnknownOption(
  Schema.fromJsonString(RouterState),
)

/**
 * The state a server render embedded in the page (`stateScript`), if any and
 * valid, once: the first router of the page takes it, so a router made later
 * (a server render in the same process, a test) does not start from old data.
 */
export const readState = (): RouterState | undefined => {
  if (typeof document === "undefined") return undefined
  const script = document.getElementById(stateId)
  if (script === null || script.hasAttribute("data-taken")) return undefined
  script.setAttribute("data-taken", "")
  return Option.getOrUndefined(decodeState(script.textContent ?? ""))
}

export interface RouterOptions<Pages> {
  readonly root: AnyRoute
  /** One page per route that renders something; a route without one renders its children. */
  readonly pages: Pages
  readonly context?: Record<string, unknown>
  readonly defaults?: Partial<Defaults>
}

/** The services the pages and their routes' loaders need. */
export type PagesServices<Pages extends ReadonlyArray<Page<unknown>>> =
  Pages[number] extends infer P ? (P extends Page<infer R> ? R : never) : never

const covered = (
  route: AnyRoute,
  pages: ReadonlyMap<AnyRoute, unknown>,
): boolean =>
  pages.has(route) || route.children.some((child) => covered(child, pages))

const checkPages = (
  route: AnyRoute,
  pages: ReadonlyMap<AnyRoute, unknown>,
): void => {
  const loads =
    route.options.loader !== undefined || route.options.beforeLoad !== undefined
  if (loads && !covered(route, pages))
    throw new SigilError(
      SIGIL_UNCHECKED_LOADER,
      `Router.layer, route "${route.fullPath}"`,
    )
  for (const child of route.children) checkPages(child, pages)
}

type Outcome =
  | {
      readonly _tag: "Loaded"
      readonly data: unknown
      readonly revalidate: Effect.Effect<unknown, unknown> | undefined
      readonly component: AnyPageComponent | undefined
    }
  | { readonly _tag: "Failed"; readonly cause: Cause.Cause<unknown> }

/** A loader's or beforeLoad's failure as an outcome; a `Redirect` stays a failure, for the navigation. */
const settle = (
  effect: Effect.Effect<Outcome, unknown>,
): Effect.Effect<Outcome, Redirect> =>
  Effect.catchCause(effect, (cause) => {
    const redirect = redirectOf(cause)
    return redirect === undefined
      ? Effect.succeed<Outcome>({ _tag: "Failed", cause })
      : Effect.fail(redirect)
  })

/** A loader with reactivity keys: the load its key reruns, and how to stop listening. */
interface Watched {
  key: LoadKey
  readonly cancel: () => void
}

/**
 * The router of an app. Requires the services of every page and loader, so a
 * missing one is a type error where the app is assembled, a `History`, and
 * the `Reactivity` that loaders' keys are invalidated through.
 * Its fibers belong to the Scope: closing it interrupts and awaits them.
 * In a page a server rendered, it starts from the loader results the server
 * put in it (`stateScript`): those matches do not load again.
 */
const make = <const Pages extends ReadonlyArray<Page<unknown>>>(
  options: RouterOptions<Pages>,
): Effect.Effect<
  RouterShape,
  never,
  | Exclude<PagesServices<Pages>, Scope.Scope | Router>
  | History
  | Reactivity.Reactivity
  | Scope.Scope
> =>
  Effect.gen(function* () {
    const history = yield* History
    const reactivity = yield* Reactivity.Reactivity
    const pages = new Map(
      options.pages.map((page) => [page.route, page.component]),
    )
    checkPages(options.root, pages)
    type R = never
    const config: Defaults = { ...defaults, ...options.defaults }
    const serverRender = yield* ServerRender
    const scope = yield* Scope.Scope
    const runtime = yield* makeRuntime
    const runNavigation = yield* FiberHandle.makeRuntime<R, unknown, void>()
    const preloads = yield* FiberMap.make<string>()
    const runPreload = yield* FiberMap.runtime(preloads)<R>()
    const reloads = yield* FiberMap.make<string>()
    const runReload = yield* FiberMap.runtime(reloads)<R>()
    const watched = new Map<string, Watched>()
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const entry of watched.values()) entry.cancel()
        watched.clear()
      }),
    )
    const routesById = new Map<string, AnyRoute>()
    const collect = (route: AnyRoute) => {
      routesById.set(route.id, route)
      route.children.forEach(collect)
    }
    collect(options.root)
    const matcher = FindMyWay.make<AnyRoute>({
      ignoreTrailingSlash: true,
      caseSensitive: true,
    })
    for (const leaf of leaves(options.root))
      matcher.on("GET", leaf.fullPath as FindMyWay.PathInput, leaf)

    const cache = yield* Cache.makeWith(
      (key: LoadKey) =>
        Effect.flatMap(key.load, (data) =>
          Effect.map(Clock.currentTimeMillis, (updatedAt): CacheEntry => ({
            data,
            updatedAt,
            preload: key.preload,
          })),
        ),
      {
        capacity: Number.POSITIVE_INFINITY,
        timeToLive: (exit, key) =>
          Exit.isSuccess(exit) ? optionOf(key.route, "gcTime") : 0,
      },
    )
    /** The reload counter of each match id with a reload in flight, shared by a match made meanwhile. */
    const refreshing = new Map<string, Signal<number>>()
    const location = signal(history.location())
    const matches = signal<ReadonlyArray<Match>>([])
    const pending = signal(false)
    const pendingLocation = signal<Location | undefined>(undefined)
    const notFoundSignal = signal(false)
    const idle = yield* Latch.make(false)
    /** Where the current navigation goes, and how many background reloads run: what `sigil/test` waits for. */
    let target = history.location().href
    let reloadsRunning = 0

    const resolve = (loc: Location): Resolved => {
      const found = matcher.find("GET", loc.pathname)
      const search = rawSearch(loc.search)
      if (found !== undefined) {
        const params = found.handler.decodeParams(found.params)
        if (Option.isSome(params)) {
          return {
            route: found.handler,
            branch: branchOf(found.handler),
            params: params.value,
            search: found.handler.decodeSearch(search),
            notFound: false,
          }
        }
      }
      return {
        route: options.root,
        branch: [options.root],
        params: {},
        search: {},
        notFound: true,
      }
    }

    /** route id + its own path params + its loaderDeps: the cache, dedup and remount key. */
    const matchId = (
      route: AnyRoute,
      params: Record<string, unknown>,
      search: Record<string, unknown>,
    ) => {
      const names = Array.from(
        route.fullPath.matchAll(/:([A-Za-z0-9_]+)\??|\*/g),
        (m) => m[1] ?? "*",
      )
      const own = names.map((name) => params[name])
      const deps = route.options.loaderDeps?.({ search })
      return `${route.id}|${JSON.stringify(own)}|${deps === undefined ? "" : JSON.stringify(deps)}`
    }

    /** route id + its own path params: what keeps a page mounted. */
    const matchKey = (route: AnyRoute, params: Record<string, unknown>) => {
      const names = Array.from(
        route.fullPath.matchAll(/:([A-Za-z0-9_]+)\??|\*/g),
        (m) => m[1] ?? "*",
      )
      return `${route.id}|${JSON.stringify(names.map((name) => params[name]))}`
    }

    const makeMatch = (
      route: AnyRoute,
      id: string,
      params: Record<string, unknown>,
      search: Record<string, unknown>,
    ): Match => ({
      id,
      key: matchKey(route, params),
      route,
      params,
      search: signal(search),
      context: signal({}),
      data: signal<unknown>(undefined),
      status: signal<MatchStatus>("pending"),
      cause: signal<Cause.Cause<unknown> | undefined>(undefined),
      component: signal<AnyPageComponent | undefined>(undefined),
      refreshes: refreshing.get(id) ?? signal(0),
      refreshError: signal<Cause.Cause<unknown> | undefined>(undefined),
    })

    const optionOf = <
      K extends
        | "staleTime"
        | "preloadStaleTime"
        | "gcTime"
        | "pendingMs"
        | "pendingMinMs",
    >(
      route: AnyRoute,
      key: K,
    ): number => {
      for (let r: AnyRoute | undefined = route; r !== undefined; r = r.parent) {
        const value = r.options[key]
        if (value !== undefined) return value
      }
      return config[key]
    }

    /**
     * Starts the deferred fields of loader data (`Route.defer`) in the
     * router's Scope, with the loader's services, without waiting: each
     * becomes an accessor of its `AsyncResult`.
     */
    const startDeferred = (data: unknown): Effect.Effect<unknown> =>
      Effect.gen(function* () {
        if (typeof data !== "object" || data === null || Array.isArray(data))
          return data
        const entries = Object.entries(data).filter(([, value]) =>
          isDefer(value),
        )
        if (entries.length === 0) return data
        const out: Record<string, unknown> = { ...data }
        const fields = new Map<string, DeferredField>()
        for (const [key, value] of entries) {
          const cell = signal<AsyncResult.AsyncResult<unknown, unknown>>(
            AsyncResult.initial(true),
          )
          const fiber = yield* Effect.forkIn(
            Effect.flatMap(
              Effect.exit((value as Defer<unknown, unknown, never>).effect),
              (exit) =>
                Effect.sync(() => {
                  if (
                    Exit.isFailure(exit) &&
                    Cause.hasInterruptsOnly(exit.cause)
                  )
                    return
                  cell.set(AsyncResult.fromExit(exit))
                }),
            ),
            scope,
          )
          out[key] = () => cell()
          fields.set(key, { cell, fiber })
        }
        deferredOf.set(out, fields)
        return out
      })

    /** Runs one loader through the cache: fresh hit, stale hit plus background reload, or a load. */
    const load = (
      route: AnyRoute,
      id: string,
      args: {
        readonly params: Record<string, unknown>
        readonly search: Record<string, unknown>
        readonly context: Record<string, unknown>
        readonly deps: unknown
      },
      preload: boolean,
    ): Effect.Effect<
      {
        readonly data: unknown
        readonly revalidate: Effect.Effect<unknown, unknown> | undefined
      },
      unknown
    > =>
      Effect.gen(function* () {
        const loader = route.options.loader
        if (loader === undefined)
          return { data: undefined, revalidate: undefined }
        const key = new LoadKey(
          id,
          route,
          preload,
          (
            loader({ ...args, preload }) as Effect.Effect<unknown, unknown, R>
          ).pipe(
            (self) => timed(self, "loader", route.id, { match: id, preload }),
            Effect.withSpan("sigil.loader", {
              attributes: { route: route.id, preload },
            }),
            Effect.flatMap(startDeferred),
          ),
        )
        const keys: ReadonlyArray<string> | undefined =
          route.options.reactivityKeys?.({
            params: args.params,
            deps: args.deps,
          })
        if (keys !== undefined) listen(key, keys)
        const cached = yield* Cache.getSuccess(cache, key)
        if (Option.isNone(cached)) {
          // A superseded navigation stops its load, unless a preload still waits for it.
          return {
            data: (yield* Cache.get(cache, key)).data,
            revalidate: undefined,
          }
        }
        const entry = cached.value
        const age = (yield* Clock.currentTimeMillis) - entry.updatedAt
        const staleTime = entry.preload
          ? optionOf(route, "preloadStaleTime")
          : optionOf(route, "staleTime")
        return {
          data: entry.data,
          revalidate:
            age < staleTime
              ? undefined
              : Effect.map(Cache.refresh(cache, key), (entry) => entry.data),
        }
      })

    /**
     * Reloads a shown match in the background. Its data stays on screen while
     * `refreshing`; a failure other than not found keeps it and sets
     * `refreshError`, a not found shows the not-found component, a redirect
     * navigates.
     */
    const refreshMatch = (
      match: Match,
      load: Effect.Effect<unknown, unknown>,
    ) =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(load)
        // A navigation may have left and come back meanwhile: update the match shown now.
        match = matches.peek().find((m) => m.id === match.id) ?? match
        if (Exit.isSuccess(exit)) {
          batch(() => {
            match.data.set(exit.value)
            match.refreshError.set(undefined)
            match.cause.set(undefined)
            match.status.set("success")
          })
          return
        }
        if (Cause.hasInterruptsOnly(exit.cause)) return
        const redirect = redirectOf(exit.cause)
        if (redirect !== undefined) {
          if (redirect.replace) history.replace(redirect.href)
          else history.push(redirect.href)
          return
        }
        batch(() => {
          if (isNotFound(exit.cause)) {
            match.cause.set(exit.cause)
            match.status.set("notFound")
          } else match.refreshError.set(exit.cause)
        })
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            match.refreshes.update((n) => n - 1)
            if (match.refreshes.peek() === 0) refreshing.delete(match.id)
          }),
        ),
        (body) =>
          Effect.andThen(
            Effect.sync(() => {
              refreshing.set(match.id, match.refreshes)
              match.refreshes.update((n) => n + 1)
            }),
            body,
          ),
      )

    /** Reloads one loader whose keys were invalidated; a newer invalidation of the same match interrupts it. */
    const reload = Effect.fn("sigil.reload")(function* (id: string) {
      const entry = watched.get(id)
      if (entry === undefined) return
      const key = new LoadKey(id, entry.key.route, false, entry.key.load)
      const match = matches.peek().find((match) => match.id === id)
      yield* note("reload", entry.key.route.id, {
        match: id,
        shown: match !== undefined,
      })
      // Not shown: drop the result, so the next visit loads it again.
      if (match === undefined) return yield* Cache.invalidate(cache, key)
      yield* refreshMatch(
        match,
        Effect.map(Cache.refresh(cache, key), (entry) => entry.data),
      ).pipe(
        // Stopped because the match left: its cached result is out of date.
        Effect.onInterrupt(() => Cache.invalidate(cache, key)),
      )
    })

    const counted = <A, E>(reload: Effect.Effect<A, E>) =>
      Effect.andThen(
        Effect.sync(() => reloadsRunning++),
        Effect.ensuring(
          reload,
          Effect.sync(() => reloadsRunning--),
        ),
      )

    /** Ids invalidated during the current `reloadDelay` window. */
    const dirty = new Set<string>()
    /** Ids whose fresh data came with the invalidation (`apply`): not reloaded in this window. */
    const skip = new Set<string>()
    let flushing = false
    const runFlush = yield* FiberHandle.makeRuntime<R, never, void>()
    const flush = Effect.sync(() => {
      flushing = false
      const ids = [...dirty].filter((id) => !skip.has(id))
      dirty.clear()
      skip.clear()
      for (const id of ids) runReload(id, counted(reload(id)))
    })
    const startWindow = () => {
      if (flushing) return
      flushing = true
      runFlush(Effect.andThen(Effect.sleep(config.reloadDelay), flush))
    }
    /** Collects invalidations for `reloadDelay`, so a burst reloads each match once. */
    const schedule = (id: string) => {
      dirty.add(id)
      startWindow()
    }

    /** Listens to a loader's keys, once per match id; the latest load is the one a key reruns. */
    const listen = (key: LoadKey, keys: ReadonlyArray<string>) => {
      const entry = watched.get(key.id)
      if (entry !== undefined) {
        entry.key = key
        return
      }
      watched.set(key.id, {
        key,
        cancel: reactivity.registerUnsafe(keys, () => schedule(key.id)),
      })
    }

    /** Stops listening for matches that are neither shown nor cached any more. */
    const forget = Effect.fnUntraced(function* (shown: ReadonlyArray<string>) {
      for (const [id, entry] of watched) {
        if (shown.includes(id) || (yield* Cache.has(cache, entry.key))) continue
        entry.cancel()
        watched.delete(id)
      }
    })

    /** beforeLoad down the branch; returns each route's accumulated context. */
    const runBeforeLoads = Effect.fnUntraced(function* (
      resolved: Resolved,
      loc: Location,
      preload: boolean,
    ) {
      let context: Record<string, unknown> = { ...options.context }
      const contexts: Array<Record<string, unknown>> = []
      for (const route of resolved.branch) {
        const beforeLoad = route.options.beforeLoad
        if (beforeLoad !== undefined) {
          const startedAt = yield* Clock.currentTimeMillis
          const own = yield* (
            beforeLoad({
              params: resolved.params,
              search: resolved.search,
              context,
              preload,
              location: loc,
            }) as Effect.Effect<Record<string, unknown> | undefined, unknown, R>
          ).pipe(
            Effect.withSpan("sigil.beforeLoad", {
              attributes: { route: route.id, preload },
            }),
          )
          const took = (yield* Clock.currentTimeMillis) - startedAt
          const waiting = resolved.branch
            .slice(resolved.branch.indexOf(route))
            .some((r) => r.options.loader !== undefined)
          if (!preload && waiting && took > config.slowBeforeLoadMs)
            yield* diagnose(SIGIL_LOADER_WATERFALL, {
              where: `beforeLoad of "${route.fullPath}" took ${took} ms`,
            })
          if (own !== undefined) context = { ...context, ...own }
        }
        contexts.push(context)
      }
      return contexts
    })

    const commit = (
      loc: Location,
      next: ReadonlyArray<Match>,
      contexts: ReadonlyArray<Record<string, unknown>>,
      outcomes: ReadonlyArray<Outcome> | undefined,
      notFound: boolean,
    ) =>
      batch(() => {
        next.forEach((match, i) => {
          match.context.set(contexts[i] ?? {})
          const resolvedSearch = match.route.decodeSearch(rawSearch(loc.search))
          if (
            JSON.stringify(resolvedSearch) !==
            JSON.stringify(match.search.peek())
          )
            match.search.set(resolvedSearch)
          const outcome = outcomes?.[i]
          if (outcome === undefined) {
            if (match.status.peek() !== "success") match.status.set("pending")
          } else if (outcome._tag === "Loaded") {
            match.data.set(outcome.data)
            match.component.set(outcome.component)
            match.cause.set(undefined)
            match.status.set("success")
          } else {
            match.cause.set(outcome.cause)
            match.status.set(isNotFound(outcome.cause) ? "notFound" : "error")
          }
        })
        notFoundSignal.set(notFound)
        location.set(loc)
        // A match that leaves stops its background reload, and the load it made.
        for (const match of matches.peek())
          if (!next.some((kept) => kept.id === match.id)) {
            Option.map(FiberMap.getUnsafe(reloads, match.id), (fiber) =>
              fiber.interruptUnsafe(),
            )
            // And its deferred loads: the cached data would wait forever, so it goes too.
            const waiting = [
              ...(fieldsOf(match.data.peek())?.values() ?? []),
            ].filter((field) => AsyncResult.isInitial(field.cell.peek()))
            if (waiting.length > 0) {
              for (const field of waiting) field.fiber?.interruptUnsafe()
              runTask(
                Cache.invalidate(
                  cache,
                  new LoadKey(match.id, match.route, false, Effect.void),
                ),
              )
            }
          }
        matches.set(next)
      })

    /** One navigation; succeeds with the `Redirect` to follow, if any. */
    const navigation = Effect.fn("sigil.navigate")(function* (
      loc: Location,
      force: boolean,
    ) {
      yield* Effect.annotateCurrentSpan("href", loc.href)
      yield* note("navigate", "start", { href: loc.href })
      const resolved = resolve(loc)
      const previous = new Map(matches.peek().map((m) => [m.id, m]))
      const ids = resolved.branch.map((route) =>
        matchId(route, resolved.params, resolved.search),
      )
      const contexts = yield* runBeforeLoads(resolved, loc, false).pipe(
        Effect.map((contexts) => ({ _tag: "Ok" as const, contexts })),
        Effect.catchCause((cause) => {
          const redirect = redirectOf(cause)
          return redirect === undefined
            ? Effect.succeed({ _tag: "Failed" as const, cause })
            : Effect.fail(redirect)
        }),
      )
      const next = resolved.branch.map(
        (route, i) =>
          previous.get(ids[i]!) ??
          makeMatch(route, ids[i]!, resolved.params, resolved.search),
      )

      const loadMatch = (
        match: Match,
        i: number,
      ): Effect.Effect<Outcome, Redirect> => {
        const component = resolveComponent(pages.get(match.route))
        if (
          !force &&
          previous.get(match.id) === match &&
          match.status.peek() === "success"
        ) {
          return component.pipe(
            Effect.map((component): Outcome => ({
              _tag: "Loaded",
              data: match.data.peek(),
              revalidate: undefined,
              component,
            })),
          )
        }
        const args = {
          params: resolved.params,
          search: resolved.search,
          context: contexts._tag === "Ok" ? contexts.contexts[i]! : {},
          deps: match.route.options.loaderDeps?.({ search: resolved.search }),
        }
        return settle(
          Effect.all([load(match.route, match.id, args, false), component], {
            concurrency: 2,
          }).pipe(
            Effect.map(([loaded, component]): Outcome => ({
              _tag: "Loaded",
              data: loaded.data,
              revalidate: loaded.revalidate,
              component,
            })),
          ),
        )
      }
      const loadAll = Effect.forEach(next, loadMatch, {
        concurrency: "unbounded",
      })

      const outcomes =
        contexts._tag === "Failed"
          ? next.map((): Outcome => ({ _tag: "Failed", cause: contexts.cause }))
          : serverRender
            ? yield* loadAll
            : yield* Effect.gen(function* () {
                const loading = yield* Effect.forkChild(loadAll)
                const early = yield* Fiber.join(loading).pipe(
                  Effect.timeoutOption(optionOf(resolved.route, "pendingMs")),
                )
                if (Option.isSome(early)) return early.value
                // Too slow: show the new branch with its pending components, then finish.
                commit(
                  loc,
                  next,
                  contexts.contexts,
                  undefined,
                  resolved.notFound,
                )
                const shownAt = yield* Clock.currentTimeMillis
                const outcomes = yield* Fiber.join(loading)
                const elapsed = (yield* Clock.currentTimeMillis) - shownAt
                const minimum = optionOf(resolved.route, "pendingMinMs")
                if (elapsed < minimum) yield* Effect.sleep(minimum - elapsed)
                return outcomes
              })

      commit(
        loc,
        next,
        contexts._tag === "Ok" ? contexts.contexts : next.map(() => ({})),
        outcomes,
        resolved.notFound,
      )
      yield* note("navigate", "commit", {
        href: loc.href,
        status: resolved.notFound
          ? "notFound"
          : (outcomes.flatMap((outcome) =>
              outcome._tag === "Failed"
                ? [isNotFound(outcome.cause) ? "notFound" : "error"]
                : [],
            )[0] ?? "success"),
        routes: next.map((match) => match.route.id),
      })
      yield* forget(ids)

      for (let i = 0; i < next.length; i++) {
        const outcome = outcomes[i]!
        if (outcome._tag !== "Loaded" || outcome.revalidate === undefined)
          continue
        const match = next[i]!
        yield* Effect.sync(() =>
          runReload(
            match.id,
            counted(refreshMatch(match, outcome.revalidate!)),
          ),
        )
      }
      return undefined
    })

    const finish = () => {
      pending.set(false)
      pendingLocation.set(undefined)
      idle.openUnsafe()
    }

    const scrollPositions = new Map<string, number>()
    const hasWindow = typeof window !== "undefined"

    /** Starts a navigation; a newer one interrupts it, so a superseded one never commits or scrolls. */
    const start = (loc: Location, action: HistoryAction, force = false) => {
      target = loc.href
      pending.set(true)
      pendingLocation.set(loc)
      idle.closeUnsafe()
      if (config.scrollRestoration && hasWindow && action !== "replace")
        scrollPositions.set(location.peek().key, window.scrollY)
      runNavigation(
        navigation(loc, force).pipe(
          Effect.catchCause((cause) => {
            const redirect = redirectOf(cause)
            if (redirect !== undefined) return Effect.succeed(redirect)
            if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause)
            return Effect.as(
              diagnose(SIGIL_NAVIGATION_FAILED, {
                where: loc.href,
                cause,
                level: "Error",
              }),
              undefined,
            )
          }),
          Effect.flatMap((redirect) =>
            redirect !== undefined
              ? // Yield first: a navigation that finishes synchronously is still inside its own
                // runNavigation call, and the navigation it starts must replace it, not be replaced.
                Effect.andThen(
                  Effect.yieldNow,
                  Effect.sync(() =>
                    redirect.replace
                      ? history.replace(redirect.href)
                      : history.push(redirect.href),
                  ),
                )
              : Effect.sync(() => {
                  if (
                    config.scrollRestoration &&
                    hasWindow &&
                    typeof window.scrollTo === "function"
                  ) {
                    if (loc.hash !== "")
                      document
                        .getElementById(loc.hash.slice(1))
                        ?.scrollIntoView()
                    else if (action !== "replace")
                      window.scrollTo(
                        0,
                        (action === "pop" ? scrollPositions.get(loc.key) : 0) ??
                          0,
                      )
                  }
                  finish()
                }),
          ),
        ),
      )
    }

    const preloadNow = Effect.fnUntraced(function* (href: string) {
      const url = new URL(href, origin)
      const loc: Location = {
        pathname: url.pathname,
        search: url.search,
        hash: url.hash,
        href,
        key: "preload",
      }
      const resolved = resolve(loc)
      if (resolved.notFound) return
      const contexts = yield* runBeforeLoads(resolved, loc, true)
      yield* Effect.forEach(
        resolved.branch,
        (route, i) =>
          Effect.all([
            load(
              route,
              matchId(route, resolved.params, resolved.search),
              {
                params: resolved.params,
                search: resolved.search,
                context: contexts[i]!,
                deps: route.options.loaderDeps?.({ search: resolved.search }),
              },
              true,
            ),
            resolveComponent(pages.get(route)),
          ]),
        { concurrency: "unbounded", discard: true },
      )
    })

    /** Puts server-loaded results in the cache as fresh as a preload, and in shown matches. */
    const seed = Effect.fnUntraced(function* (state: RouterState) {
      for (const entry of state.matches) {
        const route = routesById.get(entry.id.slice(0, entry.id.indexOf("|")))
        const schema = route?.options.schema
        if (route === undefined || schema === undefined) continue
        const decoded = yield* Effect.option(
          Schema.decodeEffect(Schema.toCodecJson(schema))(entry.data),
        )
        if (Option.isNone(decoded)) continue
        const data =
          entry.deferred === undefined
            ? decoded.value
            : withResults(
                decoded.value as Record<string, unknown>,
                entry.deferred,
              )
        // A preload entry: fresh for preloadStaleTime, it was just loaded on the server.
        yield* Cache.set(
          cache,
          new LoadKey(entry.id, route, true, Effect.die("sigil: seeded")),
          {
            data,
            updatedAt: yield* Clock.currentTimeMillis,
            preload: true,
          },
        )
        skip.add(entry.id)
        const match = matches.peek().find((match) => match.id === entry.id)
        if (match !== undefined)
          batch(() => {
            match.data.set(data)
            match.refreshError.set(undefined)
            match.cause.set(undefined)
            match.status.set("success")
          })
      }
    })
    // The loader results of a server render: those matches do not load again.
    const served = readState()
    if (served !== undefined) {
      yield* seed(served)
      skip.clear()
    }

    const unwatch = (yield* Work).watch(() =>
      pending.peek()
        ? { what: `the navigation to ${target}` }
        : flushing
          ? { what: "invalidated loaders waiting reloadDelay" }
          : reloadsRunning > 0
            ? { what: `${reloadsRunning} background reload(s)` }
            : undefined,
    )
    yield* Effect.addFinalizer(() => Effect.sync(unwatch))
    const blockers = new Set<Blocker>()
    const runTask = yield* FiberSet.makeRuntime<R, void, never>()
    /** Whether a blocker keeps the user here instead of going `to`; asked in order, the first `true` wins. */
    const blocked = (to: Location): Effect.Effect<boolean> =>
      Effect.suspend(() => {
        const asked = [...blockers]
        const ask = (i: number): Effect.Effect<boolean> =>
          i === asked.length
            ? Effect.succeed(false)
            : Effect.flatMap(asked[i]!(to), (stay) =>
                stay ? Effect.succeed(true) : ask(i + 1),
              )
        return ask(0)
      })
    /** A push the router makes to put back the entry Back left: not a navigation. */
    let restoring = false
    const unlisten = history.listen((loc, action) => {
      if (restoring) return
      if (action !== "pop" || blockers.size === 0) return start(loc, action)
      // Back or forward already moved the history: ask, then go on or put the left entry back.
      const left = location.peek()
      runTask(
        Effect.map(blocked(loc), (stay) => {
          if (!stay) return start(loc, action)
          restoring = true
          try {
            history.push(left.href)
          } finally {
            restoring = false
          }
        }),
      )
    })
    yield* Effect.addFinalizer(() => Effect.sync(unlisten))
    start(history.location(), "replace")
    // Time travel moves the router itself; navigations asked meanwhile are ignored.
    const replay = yield* Replay
    const unplace = replay.place({
      href: () => location.peek().href,
      show: (href) =>
        Effect.andThen(
          Effect.sync(() => history.replace(href)),
          idle.await,
        ),
    })
    yield* Effect.addFinalizer(() => Effect.sync(unplace))

    const goNow = (href: string, replace: boolean) => {
      if (replay.travelling()) return
      if (replace) history.replace(href)
      else history.push(href)
    }
    /** Goes to `href` unless a blocker keeps the user here; checked before any `beforeLoad`. */
    const goChecked = (href: string, replace: boolean): Effect.Effect<void> =>
      Effect.suspend(() =>
        blockers.size === 0 || replay.travelling()
          ? Effect.sync(() => goNow(href, replace))
          : Effect.flatMap(blocked(locationOf(href)), (stay) =>
              stay ? Effect.void : Effect.sync(() => goNow(href, replace)),
            ),
      )
    /** For event handlers: synchronous when nothing blocks, else run in the router's Scope. */
    const go = (href: string, replace: boolean) => {
      if (blockers.size === 0) goNow(href, replace)
      else runTask(goChecked(href, replace))
    }
    const schedulePreload = (href: string) => {
      if (config.preload === false) return
      runPreload(
        href,
        Effect.sleep(config.preloadDelay).pipe(
          Effect.andThen(Effect.forkIn(Effect.ignore(preloadNow(href)), scope)),
        ),
        { onlyIfMissing: true },
      )
    }
    const cancelPreload = (href: string) => {
      const timer = FiberMap.getUnsafe(preloads, href)
      if (Option.isSome(timer)) timer.value.interruptUnsafe()
    }
    const hrefOf = (route: AnyRoute, to: HrefOptions | undefined) =>
      printHref(route, to)

    const shape: RouterShape = {
      location,
      matches,
      pending,
      pendingLocation,
      notFound: notFoundSignal,
      navigate: (route, ...[to]) =>
        Effect.suspend(() =>
          goChecked(hrefOf(route, to), to?.replace === true),
        ),
      parse: (href) => {
        const url = new URL(href, origin)
        if (url.origin !== origin) return Option.none()
        const resolved = resolve({
          pathname: url.pathname,
          search: url.search,
          hash: url.hash,
          href,
          key: "parse",
        })
        if (resolved.notFound) return Option.none()
        return Option.some({
          route: resolved.route as AnyTypedRoute,
          params: resolved.params,
          search: resolved.search,
          hash: url.hash === "" ? undefined : url.hash.slice(1),
        })
      },
      preload: (route, ...[to]) =>
        Effect.sync(() => schedulePreload(hrefOf(route, to))),
      cancelPreload: (route, ...[to]) =>
        Effect.sync(() => cancelPreload(hrefOf(route, to))),
      invalidate: Effect.andThen(
        Cache.invalidateAll(cache),
        Effect.sync(() => start(location.peek(), "replace", true)),
      ),
      back: Effect.sync(() => {
        if (!replay.travelling()) history.back()
      }),
      dehydrate: Effect.fnUntraced(function* (keys) {
        const out: Array<RouterState["matches"][number]> = []
        for (const match of matches.peek()) {
          const schema = match.route.options.schema
          if (schema === undefined || match.status.peek() !== "success")
            continue
          if (keys !== undefined) {
            const own: ReadonlyArray<string> =
              match.route.options.reactivityKeys?.({
                params: match.params,
                deps: match.route.options.loaderDeps?.({
                  search: match.search.peek(),
                }),
              }) ?? []
            if (!own.some((key) => keys.includes(key))) continue
          }
          // Deferred fields are sent resolved; one that has not succeeded leaves the match to the browser.
          const shown = match.data.peek()
          const fields = fieldsOf(shown)
          let resolved = shown
          if (fields !== undefined) {
            const values: Record<string, unknown> = { ...(shown as object) }
            let ready = true
            for (const [key, field] of fields) {
              const result = field.cell.peek()
              if (AsyncResult.isSuccess(result)) values[key] = result.value
              else ready = false
            }
            if (!ready) continue
            resolved = values
          }
          const data = yield* Schema.encodeUnknownEffect(
            Schema.toCodecJson(schema),
          )(resolved).pipe(Effect.orDie)
          out.push(
            fields === undefined
              ? { id: match.id, data: data as Schema.Json }
              : {
                  id: match.id,
                  data: data as Schema.Json,
                  deferred: [...fields.keys()],
                },
          )
        }
        return { matches: out, keys: keys ?? [] }
      }),
      apply: Effect.fnUntraced(function* (state) {
        yield* seed(state)
        startWindow()
        yield* reactivity.invalidate(state.keys)
      }),
      refresh: Effect.sync(() => {
        for (const id of watched.keys()) schedule(id)
      }),
      meta: () =>
        matches().flatMap((match) => {
          const meta = match.route.options.meta?.({
            params: match.params,
            data: match.data(),
          })
          return meta === undefined ? [] : [meta]
        }),
      settled: idle.await,
    }
    internals.set(shape, {
      blockers,
      servedLive: served?.live,
      awaitDeferred: Effect.suspend(() =>
        Effect.forEach(
          matches
            .peek()
            .flatMap((match) =>
              [...(fieldsOf(match.data.peek())?.values() ?? [])].flatMap(
                (field) => (field.fiber === undefined ? [] : [field.fiber]),
              ),
            ),
          Fiber.await,
          { discard: true, concurrency: "unbounded" },
        ),
      ),
      runtime,
      go,
      preload: schedulePreload,
      cancelPreload,
      reset: () => {
        runTask(shape.invalidate)
      },
    })
    yield* (yield* WebMcp).router(
      leaves(options.root).filter((route) => pages.has(route)),
      shape,
    )
    return shape
  }) as Effect.Effect<
    RouterShape,
    never,
    | Exclude<PagesServices<Pages>, Scope.Scope | Router>
    | History
    | Reactivity.Reactivity
    | Scope.Scope
  >

/**
 * The router service. Build it with `Router.layer({ root, pages })` (it needs
 * a `History` and every page's services); pages and components read it with
 * `yield* Router`, and `RouterView()` renders it.
 */
export class Router extends Context.Service<Router, RouterShape>()(
  "sigil/router/Router",
) {
  static readonly layer = <const Pages extends ReadonlyArray<Page<unknown>>>(
    options: RouterOptions<Pages>,
  ) => Layer.effect(Router, make(options))
  /**
   * Keeps the user on the page while the Scope is open (a component's, when
   * yielded in its body): before each navigation, links, `navigate`,
   * `setSearch` and the browser's Back included, `shouldBlock(to)` answers
   * whether to stay. It runs before any `beforeLoad`, and may wait, such as
   * for a machine's `Leaving` state to be answered. On Back, the entry it
   * left is pushed again. Redirects and `invalidate` are not asked.
   */
  static readonly block = <R>(
    shouldBlock: (to: Location) => Effect.Effect<boolean, never, R>,
  ): Effect.Effect<void, never, Router | Scope.Scope | R> =>
    Effect.gen(function* () {
      const { blockers } = internalsOf(yield* Router)
      const context = yield* Effect.context<R>()
      const blocker: Blocker = (to) =>
        Effect.provideContext(shouldBlock(to), context)
      blockers.add(blocker)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          blockers.delete(blocker)
        }),
      )
    })
}
