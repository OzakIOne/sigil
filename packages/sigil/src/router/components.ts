import { Cause, Context, Effect, Option, type Scope } from "effect"
import { SigilError, SIGIL_NO_ROUTER } from "../diagnostics/codes.ts"
import { computed, untrack, watch } from "../signal/core.ts"
import { HostEffects } from "../render/platform.ts"
import { ErrorBoundary } from "../render/scoped.ts"
import {
  type Child,
  component,
  currentContext,
  element,
  nodes,
  type Props,
  type ServiceFreeChild,
  type View,
  view,
  withRuntime,
} from "../render/view.ts"
import type { Location } from "./history.ts"
import {
  type AnyRoute,
  type AnyTypedRoute,
  type HrefArgs,
  type MatchHandle,
  type ParamsOf,
  printHref,
  type SearchOf,
} from "./route.ts"
import { type Match, Router, type RouterShape } from "./router.ts"

/** How many Outlets are above: which match an Outlet renders. */
const OutletDepth = Context.Reference<number>("sigil/router/OutletDepth", {
  defaultValue: () => 0,
})

/**
 * The router for `Link` and `Outlet`. They are service-free so JSX can use
 * them (JSX cannot carry services), so they read it at build time; pages and
 * components read it typed, with `yield* Router`.
 */
const routerFor = (caller: string): RouterShape => {
  const router = Context.getOption(currentContext(caller), Router)
  if (Option.isNone(router)) throw new SigilError(SIGIL_NO_ROUTER, caller)
  return router.value
}

const nearest = <
  K extends "pendingComponent" | "errorComponent" | "notFoundComponent",
>(
  route: AnyRoute,
  key: K,
): AnyRoute["options"][K] | undefined => {
  for (let r: AnyRoute | undefined = route; r !== undefined; r = r.parent) {
    const value = r.options[key]
    if (value !== undefined) return value
  }
  return undefined
}

/** Draws one match: its component, or its pending / error / not-found state. */
const renderMatch =
  (router: RouterShape, match: Match, depth: number): ServiceFreeChild =>
  () => {
    const status = match.status()
    const ErrorComponent = nearest(match.route, "errorComponent")
    const reset = () => Effect.runSync(router.invalidate)
    const showError = (cause: Cause.Cause<unknown>): Child =>
      ErrorComponent === undefined
        ? `Error: ${String(Cause.squash(cause))}`
        : ErrorComponent({ cause, reset })
    return view(() =>
      withRuntime(
        (runtime) =>
          runtime.provide((context) =>
            Context.add(
              Context.add(context, OutletDepth, depth + 1),
              ErrorBoundary,
              ({ cause }) => showError(cause),
            ),
          ),
        () =>
          untrack(() => {
            if (status === "pending")
              return nodes(nearest(match.route, "pendingComponent")?.())
            if (status === "notFound") {
              const NotFoundComponent = nearest(
                match.route,
                "notFoundComponent",
              )
              return nodes(
                NotFoundComponent === undefined
                  ? "Not found"
                  : NotFoundComponent(),
              )
            }
            if (status === "error")
              return nodes(showError(match.cause.peek() ?? Cause.empty))
            return nodes(() => {
              const page = match.component()
              return page === undefined
                ? Outlet()
                : untrack(() =>
                    component(
                      page as (handle: MatchHandle<AnyTypedRoute>) => Child,
                    )(handleOf(router, match)),
                  )
            })
          }),
      ),
    )
  }

const MatchAt = (router: RouterShape, depth: number): ServiceFreeChild => {
  const match = computed(() => router.matches()[depth])
  const unmatched = computed(
    () =>
      match() === undefined &&
      router.notFound() &&
      router.matches().length === depth,
  )
  return () => {
    const current = match()
    if (current !== undefined) return renderMatch(router, current, depth)
    if (!unmatched()) return null
    const parent = untrack(router.matches)[depth - 1]
    const NotFoundComponent =
      parent === undefined
        ? undefined
        : nearest(parent.route, "notFoundComponent")
    return NotFoundComponent === undefined
      ? "Not found"
      : untrack(NotFoundComponent)
  }
}

/** Renders the child match of the route that renders it. */
export const Outlet: () => View<string, never, Scope.Scope> = component(
  function Outlet(): ServiceFreeChild {
    return MatchAt(
      routerFor("Outlet"),
      Context.get(currentContext("Outlet"), OutletDepth),
    )
  },
)

/**
 * The root of a routed app: renders the matches of the `Router` service,
 * runs pages with the services `Router.make` was given (and the renderer's
 * `HostEffects`), and keeps the
 * document title in sync. It needs `Router`, so a missing one is a type error
 * at `render`.
 */
export const RouterView = (): View<string, never, Router> =>
  view(() => {
    const outer = currentContext("RouterView")
    const router = Context.getUnsafe(outer, Router)
    // Pages run on the router's runtime, with the renderer's host effects (`render` gives the browser's).
    const host = Context.getOption(outer, HostEffects)
    return withRuntime(
      () =>
        router.runtime.provide((context) => {
          const routed = Context.add(context, Router, router)
          return host._tag === "Some"
            ? Context.add(routed, HostEffects, host.value)
            : routed
        }),
      () => {
        watch(() => {
          const titles = router
            .meta()
            .flatMap((meta) => (meta.title === undefined ? [] : [meta.title]))
          const title = titles[titles.length - 1]
          if (title !== undefined && typeof document !== "undefined")
            document.title = title
        })
        return nodes(MatchAt(router, 0))
      },
    )
  })

/** The page argument for `match`: its typed data, kept by identity while the page is mounted. */
const handleOf = (
  router: RouterShape,
  match: Match,
): MatchHandle<AnyTypedRoute> => ({
  data: () => match.data(),
  params: match.params,
  search: () => match.search(),
  context: () => match.context(),
  refreshing: () => match.refreshes() > 0,
  refreshError: () => match.refreshError(),
  setSearch: (update, options) => {
    const search = { ...match.search.peek(), ...update(match.search.peek()) }
    Effect.runSync(
      router.navigate(
        printHref(match.route, { params: match.params, search }),
        options,
      ),
    )
  },
})

export type LinkProps<T extends AnyTypedRoute> = {
  readonly to: T
  readonly children?: ServiceFreeChild
  readonly class?: string
  readonly preload?: "intent" | false
} & ([] extends HrefArgs<ParamsOf<T>, SearchOf<T>>
  ? Partial<NonNullable<HrefArgs<ParamsOf<T>, SearchOf<T>>[0]>>
  : HrefArgs<ParamsOf<T>, SearchOf<T>>[0]) &
  Omit<Props, "children" | "class" | "href">

const isActive = (
  location: Location,
  href: string,
  exact: boolean,
): boolean => {
  const pathname = new URL(href, "http://sigil.local").pathname
  if (exact) return location.pathname === pathname
  return (
    location.pathname === pathname ||
    (location.pathname.startsWith(pathname === "/" ? "/" : `${pathname}/`) &&
      pathname !== "/")
  )
}

/**
 * A typed `<a>`: prints its href from the route, navigates on click, preloads
 * on hover and focus after `preloadDelay` (cancelled if the pointer leaves),
 * and marks itself `data-status="active"` / `aria-current="page"`.
 */
export const Link: <T extends AnyTypedRoute>(
  props: LinkProps<T>,
) => View<"a", never, Scope.Scope> = component(function Link<
  T extends AnyTypedRoute,
>(props: LinkProps<T>): View<"a", never, Scope.Scope> {
  const router = routerFor("Link")
  const { to, params, search, hash, preload, children, ...rest } =
    props as LinkProps<T> & {
      readonly params?: Record<string, unknown>
      readonly search?: Record<string, unknown>
      readonly hash?: string
    }
  const href = printHref(to, { params, search, hash })
  const intent = preload ?? router.defaults.preload
  return element("a", {
    ...rest,
    href,
    "data-status": () =>
      isActive(router.location(), href, false) ? "active" : undefined,
    "aria-current": () =>
      isActive(router.location(), href, true) ? "page" : undefined,
    onClick: (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      event.preventDefault()
      Effect.runSync(router.navigate(href))
    },
    onMouseEnter: () => intent === "intent" && router.preload(href),
    onFocus: () => intent === "intent" && router.preload(href),
    onTouchStart: () => intent === "intent" && router.preload(href),
    onMouseLeave: () => router.cancelPreload(href),
    children,
  })
})
