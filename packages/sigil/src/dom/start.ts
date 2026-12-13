import { Effect, type Scope } from "effect"
import { RouterView } from "../router/components.ts"
import { Router, stateId } from "../router/router.ts"
import { render } from "./host.ts"
import { hydrate } from "./hydrate.ts"

/**
 * Starts a routed app in the browser, in `container`, for the lifetime of the
 * Scope. In a page a server rendered (`renderDocument`), the router already
 * took the server's state, so this waits until it has settled on that state
 * and hydrates `RouterView()`, the view the server drew, adopting its nodes;
 * elsewhere it renders `RouterView()`. Provide the router with `Router.layer`:
 *
 *   Layer.effectDiscard(start(document.getElementById("app")!)).pipe(
 *     Layer.provide(Router.layer({ root, pages })), …)
 */
export const start = (
  container: Element,
): Effect.Effect<void, never, Router | Scope.Scope> =>
  Effect.gen(function* () {
    if (document.getElementById(stateId) === null)
      return yield* render(RouterView(), container)
    const router = yield* Router
    yield* router.settled
    yield* hydrate(RouterView(), container)
  })
