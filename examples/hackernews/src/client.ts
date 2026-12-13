import { Effect, Layer } from "effect"
import { hydrate, render } from "sigil/dom"
import { Router, type RouterState, RouterView } from "sigil/router"
import { pages } from "./app.tsx"
import { rootRoute } from "./routes.tsx"

/**
 * The browser side, apart from the services it runs with (`main.tsx` gives
 * the real ones, tests fixtures). A server-rendered page carries its
 * loaders' data, `state`: the router starts from it without loading, and
 * `hydrate` adopts the server's HTML. Without it (a static host), the app
 * loads and renders as a SPA.
 */
export const routerLayer = (state: RouterState | undefined) =>
  Router.layer({
    root: rootRoute,
    pages,
    ...(state === undefined ? {} : { state }),
  })

export const mount = (container: HTMLElement, state: RouterState | undefined) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      // Hydration adopts what the server drew: the router must have committed that page first.
      yield* (yield* Router).settled
      yield* state === undefined
        ? render(RouterView(), container)
        : hydrate(RouterView(), container)
    }),
  )
