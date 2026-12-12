import {
  type Cause,
  Data,
  type Effect,
  Option,
  Schema,
  type Scope,
} from "effect"
import { SigilError, SIGIL_MISSING_PARAM } from "../diagnostics/codes.ts"
import type { Accessor } from "../signal/core.ts"
import type {
  Child,
  ServiceFreeChild,
  ServicesOf as ViewServices,
} from "../render/view.ts"

/**
 * Routes form a tree, as in TanStack Router: a route with children is a
 * layout that renders an `<Outlet/>`, a route without a path is a pathless
 * layout, and only leaves are registered in the matcher.
 *
 * Paths use the syntax of Effect's HttpRouter (`/notes/:id`, `/files/*`)
 * because the leaves are registered in the same FindMyWay radix tree that
 * HttpRouter uses on the server.
 */

/** The failure of a `beforeLoad` or `loader` that sends the user elsewhere; found by its tag. */
export class Redirect extends Data.TaggedError("Redirect")<{
  readonly href: string
  readonly replace: boolean
}> {}

/** The failure of a `beforeLoad` or `loader` that renders the nearest `notFound`; found by its tag. */
export class NotFound extends Data.TaggedError("NotFound")<{
  readonly message: string
}> {}

export const redirect = (
  href: string,
  options?: { readonly replace?: boolean },
): Redirect => new Redirect({ href, replace: options?.replace ?? true })

export const notFound = (message = "Not found"): NotFound =>
  new NotFound({ message })

/**
 * What a route's pending, error and not-found components may render: views
 * that need no services (components with Effect bodies are fine, they run
 * with the router's services). Their services would not be checked anywhere.
 */
export type FallbackChild = ServiceFreeChild
export type Component = () => FallbackChild

/** A page that is loaded on first use (route-level code splitting). */
export interface Lazy<F> {
  readonly _tag: "Lazy"
  readonly load: () => Promise<F>
}

/** `Route.lazy(() => import("./NotePage.tsx"))`: the module's default export is the page. */
export const lazy = <F>(
  load: () => Promise<{ readonly default: F }>,
): Lazy<F> => ({
  _tag: "Lazy",
  load: () => load().then((module) => module.default),
})

type StructFields = Schema.Struct.Fields

type Merge<A, B> = [keyof B] extends [never] ? A : Omit<A, keyof B> & B
type Simplify<A> = { [K in keyof A]: A[K] } & {}

/**
 * A reactivity key: a string made by a key set from `Route.keys`, so a
 * misspelt name or a wrong id type does not compile. It works with Effect's
 * `Reactivity` (`invalidate`, `mutation`) like any string key.
 */
export type ReactivityKey = string & { readonly "~sigil/ReactivityKey": true }

/**
 * The reactivity keys of an app, from their names and id types; `void` for a
 * key without id. `key("notes")` is `"notes"`, `key("note", 3)` is
 * `"note:3"`. Record keys (`{ note: [3] }`) are not expressible: Effect's
 * `Reactivity` also registers the bare name for them, which reloads every id.
 */
export const keys =
  <Shape extends Record<string, string | number | void>>() =>
  <const K extends keyof Shape & string>(
    ...args: Shape[K] extends void ? [name: K] : [name: K, id: Shape[K]]
  ): ReactivityKey =>
    (args.length === 1 ? args[0] : `${args[0]}:${args[1]}`) as ReactivityKey

export interface LoadArgs<Params, Search, Ctx> {
  readonly params: Params
  readonly search: Search
  readonly context: Ctx
  readonly preload: boolean
}

export interface RouteOptions<Params, Search, Deps, Ctx, Own, Data, E, R> {
  /** Segment relative to the parent. Omit it for a pathless layout. */
  readonly path?: string
  /** Decodes the path params of this segment; they are merged with the parent's. */
  readonly params?: StructFields
  /** Decodes this route's search params. Invalid values fall back to their default. */
  readonly search?: StructFields
  /**
   * Picks the search params the loader depends on. They are part of the match
   * id, so a change reloads; the rest of the search never does.
   */
  readonly loaderDeps?: (args: { readonly search: Search }) => Deps
  /** Runs serially, parent to child, on every navigation and preload. Its result extends the context. */
  readonly beforeLoad?: (
    args: LoadArgs<Params, Search, Ctx>,
  ) => Effect.Effect<Own, E | Redirect | NotFound, R>
  /** Runs in parallel with the other matches' loaders. Its result is cached by match id. */
  readonly loader?: (
    args: LoadArgs<Params, Search, Simplify<Merge<Ctx, Own>>> & {
      readonly deps: Deps
    },
  ) => Effect.Effect<Data, E | Redirect | NotFound, R>
  /**
   * The Schema of the loader's data. A route with one can send its data from
   * the server to the browser (`router.dehydrate`, `Router.make({ state })`),
   * so the first load and single-flight writes do not run the loader again.
   */
  readonly schema?: Schema.Codec<Data, unknown>
  /**
   * The reactivity keys the loader reads, as in Effect's `Reactivity`.
   * Invalidating one (`Reactivity.invalidate`, `Reactivity.mutation`) reloads
   * the loader: a shown match gets its new data in place, any other cached
   * result is dropped so the next visit loads it. Prefer string keys
   * made with `Route.keys`: `[key("note", params.id)]`.
   */
  readonly reactivityKeys?: (args: {
    readonly params: Params
    readonly deps: Deps
  }) => ReadonlyArray<ReactivityKey>
  /** Shown when the loader takes longer than `pendingMs`. Inherited from the parent. */
  readonly pendingComponent?: Component
  /**
   * Shown when this route or a child fails. `cause` keeps the typed failure
   * (`Cause.findErrorOption`) apart from defects (`Cause.hasDies`); its error
   * type is `unknown` because a child route's errors reach it too.
   */
  readonly errorComponent?: (props: {
    readonly cause: Cause.Cause<unknown>
    readonly reset: () => void
  }) => FallbackChild
  /** Shown when a `NotFound` is thrown here or below, or no child matches. */
  readonly notFoundComponent?: Component
  readonly staleTime?: number
  readonly preloadStaleTime?: number
  readonly gcTime?: number
  readonly pendingMs?: number
  readonly pendingMinMs?: number
  /** Arbitrary typed metadata, such as a breadcrumb label. */
  readonly meta?: (args: {
    readonly params: Params
    readonly data: NoInfer<Data> | undefined
  }) => RouteMeta
}

export interface RouteMeta {
  readonly title?: string
  readonly breadcrumb?: string
}

export interface AnyRoute {
  readonly id: string
  readonly fullPath: string
  readonly parent: AnyRoute | undefined
  readonly depth: number
  readonly children: Array<AnyRoute>
  readonly options: RouteOptions<any, any, any, any, any, any, any, any>
  readonly decodeParams: (
    raw: Record<string, string | undefined>,
  ) => Option.Option<Record<string, unknown>>
  /** The URL form of decoded params, through each route's param Schemas. */
  readonly encodeParams: (
    params: Record<string, unknown>,
  ) => Record<string, unknown>
  readonly decodeSearch: (
    raw: Record<string, unknown>,
  ) => Record<string, unknown>
  readonly encodeSearch: (
    search: Record<string, unknown>,
  ) => Record<string, unknown>
}

export interface Route<
  Params,
  Search,
  Ctx,
  Data,
  E = never,
  R = never,
> extends AnyRoute {
  readonly "~types": {
    readonly params: Params
    readonly search: Search
    readonly context: Ctx
    readonly data: Data
    readonly error: E
    readonly services: R
  }
  /** Prints the URL of this route. Search values equal to their default are left out. */
  readonly href: (...args: HrefArgs<Params, Search>) => string
}

/**
 * What a page receives: the typed data of its own route. A match keeps its
 * identity while its id is the same, so these accessors stay valid while the
 * page is mounted. To give it to a child component, pass it as a prop.
 */
export interface MatchHandle<T extends AnyTypedRoute> {
  readonly data: Accessor<DataOf<T>>
  readonly params: ParamsOf<T>
  readonly search: Accessor<SearchOf<T>>
  readonly context: Accessor<ContextOf<T>>
  /** True while the loader reloads in the background; `data` stays the previous value. */
  readonly refreshing: Accessor<boolean>
  /** Why the last background reload failed, until one succeeds; `data` is the previous value. */
  readonly refreshError: Accessor<Cause.Cause<unknown> | undefined>
  /** Navigates to the same route with new search params, keeping the rest. */
  readonly setSearch: (
    update: (search: SearchOf<T>) => Partial<SearchOf<T>>,
    options?: { readonly replace?: boolean },
  ) => void
}

/** A page body: a view, or an Effect (its services) that builds one. */
export type PageComponent<T extends AnyTypedRoute> = (
  match: MatchHandle<T>,
) => Child | Effect.Effect<Child, never, any>

/** A page of some route, as the router stores it. */
export type AnyPageComponent = PageComponent<AnyTypedRoute>

/** The services a page body needs. */
export type PageServices<F> = F extends (match: any) => infer Out
  ? Out extends Effect.Effect<infer V, never, infer R>
    ? ViewServices<V> | R | Scope.Scope
    : ViewServices<Out>
  : never

/**
 * A route paired with what it renders. `Router.make({ pages })` takes one per
 * route and requires the services of every page and every loader, so a
 * missing service is a type error.
 */
export interface Page<out R> {
  readonly _tag: "Page"
  readonly route: AnyRoute
  readonly component: PageComponent<any> | Lazy<PageComponent<any>>
  readonly "~services"?: () => R
}

/**
 * The page of `route`. The body gets the route's match, so a page can only
 * read its own route's data: `Route.page(noteRoute, (match) => h.h1(() =>
 * match.data().title))`, or a lazily loaded module whose default export has
 * that shape: `Route.page(noteRoute, Route.lazy(() => import("./NotePage.ts")))`.
 */
export const page = <T extends AnyTypedRoute, F extends PageComponent<T>>(
  route: T,
  component: F | Lazy<F>,
): Page<PageServices<F> | ServicesOf<T>> => ({
  _tag: "Page",
  route,
  component: component as PageComponent<any>,
})

type IsEmpty<A> = [keyof A] extends [never] ? true : false

export type HrefArgs<Params, Search> =
  IsEmpty<Params> extends true
    ? [options?: { readonly search?: Partial<Search>; readonly hash?: string }]
    : [
        options: {
          readonly params: Params
          readonly search?: Partial<Search>
          readonly hash?: string
        },
      ]

export type AnyTypedRoute = Route<any, any, any, any, any, any>
export type ParamsOf<T> =
  T extends Route<infer P, any, any, any, any, any> ? P : never
export type SearchOf<T> =
  T extends Route<any, infer S, any, any, any, any> ? S : never
export type DataOf<T> =
  T extends Route<any, any, any, infer D, any, any> ? D : never
export type ContextOf<T> =
  T extends Route<any, any, infer C, any, any, any> ? C : never
export type ServicesOf<T> =
  T extends Route<any, any, any, any, any, infer R> ? R : never
export type ErrorOf<T> =
  T extends Route<any, any, any, any, infer E, any> ? E : never

const joinPath = (parent: string, segment: string | undefined): string => {
  if (segment === undefined || segment === "" || segment === "/")
    return parent === "" ? "/" : parent
  const base = parent === "/" ? "" : parent
  return `${base}/${segment.replace(/^\/+/, "")}`.replace(/\/+$/, "") || "/"
}

/**
 * URL search values are JSON when they parse as JSON, strings otherwise, so
 * `?page=2` is the number 2 and `?q=abc` the string "abc" (TanStack's default).
 */
export const parseSearchValue = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export const stringifySearchValue = (value: unknown): string => {
  if (typeof value === "string") {
    return parseSearchValue(value) === value ? value : JSON.stringify(value)
  }
  return JSON.stringify(value)
}

const makeSearchCodec = (fields: StructFields | undefined) => {
  if (fields === undefined) {
    return {
      decode: () => ({}),
      encode: () => ({}),
    }
  }
  const perField = Object.entries(fields).map(([key, schema]) => {
    const struct = Schema.Struct({ [key]: schema }) as unknown as Schema.Codec<
      Record<string, unknown>,
      Record<string, unknown>
    >
    const decode = Schema.decodeUnknownOption(struct)
    const encode = Schema.encodeUnknownOption(struct)
    const fallback = decode({})
    const encodedDefault = Option.flatMap(fallback, encode)
    return { key, decode, encode, fallback, encodedDefault }
  })
  return {
    decode: (raw: Record<string, unknown>) => {
      const out: Record<string, unknown> = {}
      for (const { key, decode, fallback } of perField) {
        const decoded = key in raw ? decode({ [key]: raw[key] }) : Option.none()
        const value = Option.isSome(decoded) ? decoded : fallback
        if (Option.isSome(value) && key in value.value)
          out[key] = value.value[key]
      }
      return out
    },
    encode: (search: Record<string, unknown>) => {
      const out: Record<string, unknown> = {}
      for (const { key, encode, encodedDefault } of perField) {
        if (search[key] === undefined) continue
        const encoded = encode({ [key]: search[key] })
        if (Option.isNone(encoded) || !(key in encoded.value)) continue
        const value = encoded.value[key]
        const defaultValue = Option.isSome(encodedDefault)
          ? encodedDefault.value[key]
          : undefined
        if (
          defaultValue !== undefined &&
          JSON.stringify(defaultValue) === JSON.stringify(value)
        )
          continue
        out[key] = value
      }
      return out
    },
  }
}

let routeIds = 0

const build = (
  parent: AnyRoute | undefined,
  options: RouteOptions<any, any, any, any, any, any, any, any>,
  id: string | undefined,
): AnyRoute => {
  const fullPath =
    parent === undefined ? "/" : joinPath(parent.fullPath, options.path)
  const paramsCodec =
    options.params === undefined
      ? undefined
      : (Schema.Struct(options.params) as unknown as Schema.Codec<
          Record<string, unknown>,
          Record<string, unknown>
        >)
  const ownParams =
    paramsCodec === undefined
      ? undefined
      : Schema.decodeUnknownOption(paramsCodec)
  const encodeOwnParams =
    paramsCodec === undefined
      ? undefined
      : Schema.encodeUnknownOption(paramsCodec)
  const search = makeSearchCodec(options.search)
  const route: AnyRoute & { href: (options?: HrefOptions) => string } = {
    id: id ?? (parent === undefined ? "__root__" : `${fullPath}#${++routeIds}`),
    fullPath,
    parent,
    depth: parent === undefined ? 0 : parent.depth + 1,
    children: [],
    options,
    decodeParams: (raw) => {
      const inherited =
        parent === undefined ? Option.some({}) : parent.decodeParams(raw)
      if (Option.isNone(inherited)) return inherited
      if (ownParams === undefined) return inherited
      const own = ownParams(raw)
      return Option.map(own, (value) => ({ ...inherited.value, ...value }))
    },
    encodeParams: (params) => {
      const inherited =
        parent === undefined ? params : parent.encodeParams(params)
      if (encodeOwnParams === undefined) return inherited
      const own = encodeOwnParams(params)
      return Option.isSome(own) ? { ...inherited, ...own.value } : inherited
    },
    decodeSearch: (raw) => ({
      ...parent?.decodeSearch(raw),
      ...search.decode(raw),
    }),
    encodeSearch: (value) => ({
      ...parent?.encodeSearch(value),
      ...search.encode(value),
    }),
    href: (hrefOptions) => printHref(route, hrefOptions),
  }
  parent?.children.push(route)
  return route
}

interface HrefOptions {
  readonly params?: Record<string, unknown> | undefined
  readonly search?: Record<string, unknown> | undefined
  readonly hash?: string | undefined
}

/** Fills `:param` and `*` segments with the params encoded by their Schemas, and appends the encoded search. */
export const printHref = (
  route: AnyRoute,
  options: HrefOptions = {},
): string => {
  const params = route.encodeParams(options.params ?? {})
  const pathname = route.fullPath.replace(
    /:([A-Za-z0-9_]+)|\*/g,
    (match, name: string | undefined) => {
      const value = name === undefined ? params["*"] : params[name]
      if (value === undefined)
        throw new SigilError(
          SIGIL_MISSING_PARAM,
          `${match} of ${route.fullPath}`,
        )
      return name === undefined
        ? String(value)
        : encodeURIComponent(String(value))
    },
  )
  const encoded = route.encodeSearch(options.search ?? {})
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(encoded))
    query.set(key, stringifySearchValue(value))
  const search = query.toString()
  return `${pathname}${search === "" ? "" : `?${search}`}${options.hash === undefined ? "" : `#${options.hash}`}`
}

type FieldsType<F> = F extends StructFields ? Schema.Struct<F>["Type"] : {}

/** The root route: the app shell. Its context is what `Router.make` is given. */
export const root = <
  Ctx = {},
  const SF extends StructFields = {},
  Own = {},
  Data = undefined,
  E = never,
  R = never,
>(
  options: Omit<
    RouteOptions<{}, FieldsType<SF>, undefined, Ctx, Own, Data, E, R>,
    "path" | "params" | "search"
  > & {
    readonly search?: SF
  } = {},
): Route<{}, FieldsType<SF>, Simplify<Merge<Ctx, Own>>, Data, E, R> =>
  build(
    undefined,
    options as RouteOptions<any, any, any, any, any, any, any, any>,
    "__root__",
  ) as never

/** A child route. Params, search and context accumulate from the parent. */
export const make = <
  P extends AnyTypedRoute,
  const PF extends StructFields = {},
  const SF extends StructFields = {},
  Deps = undefined,
  Own = {},
  Data = undefined,
  E = never,
  R = never,
>(
  parent: P,
  options: Omit<
    RouteOptions<
      Simplify<ParamsOf<P> & FieldsType<PF>>,
      Simplify<SearchOf<P> & FieldsType<SF>>,
      Deps,
      ContextOf<P>,
      Own,
      Data,
      E,
      R
    >,
    "params" | "search"
  > & { readonly params?: PF; readonly search?: SF; readonly id?: string },
): Route<
  Simplify<ParamsOf<P> & FieldsType<PF>>,
  Simplify<SearchOf<P> & FieldsType<SF>>,
  Simplify<Merge<ContextOf<P>, Own>>,
  Data,
  E | ErrorOf<P>,
  R | ServicesOf<P>
> =>
  build(
    parent,
    options as unknown as RouteOptions<any, any, any, any, any, any, any, any>,
    options.id,
  ) as never
