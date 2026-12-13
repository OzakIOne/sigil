import { Effect, Option } from "effect"
import { Route } from "sigil/router"
import { NotFound } from "./auth/NotFound.ts"
import { CurrentSession } from "./auth/Session.ts"

/**
 * One app holds every ported example, one route each. effect/ui's examples
 * are separate apps; the auth example's routes live under `/auth`.
 */
export const rootRoute = Route.root({
  meta: () => ({ title: "effect/ui examples in sigil" }),
  notFoundComponent: () => NotFound(),
})

export const indexRoute = Route.make(rootRoute, { path: "/" })
export const counterRoute = Route.make(rootRoute, {
  path: "counter",
  meta: () => ({ title: "Counter" }),
})
export const countersRoute = Route.make(rootRoute, { path: "counters" })
export const uploadsRoute = Route.make(rootRoute, { path: "uploads" })
export const snakeRoute = Route.make(rootRoute, { path: "snake" })
export const filePreviewRoute = Route.make(rootRoute, {
  path: "file-preview",
  meta: () => ({ title: "Effect UI File Preview Example" }),
})

// ---- auth ----------------------------------------------------------------
//
// effect/ui: a flat route union split into `LoggedOutRoute` and
// `LoggedInRoute` subsets; the root's `update` guards every `ChangedRoute`
// and redirects with `Router.replace`. Here each half is a pathless layout
// whose `beforeLoad` redirects, and the signed-in half puts the session in
// the route context its pages read.

export const authRoute = Route.make(rootRoute, { path: "auth" })

export const loggedOutRoute = Route.make(authRoute, {
  id: "loggedOut",
  // Annotated: the redirect prints a route declared below, and TypeScript
  // cannot infer a route whose options read a later one.
  beforeLoad: Effect.fnUntraced(function* (): Effect.fn.Return<
    {},
    Route.Redirect,
    CurrentSession
  > {
    const session = yield* (yield* CurrentSession).get
    if (Option.isSome(session)) return yield* Route.redirect(dashboardRoute)
    return {}
  }),
})

export const homeRoute = Route.make(loggedOutRoute, {
  path: "/",
  meta: () => ({ title: "Auth" }),
})

export const loginRoute = Route.make(loggedOutRoute, {
  path: "login",
  meta: () => ({ title: "Login | Auth" }),
})

export const loggedInRoute = Route.make(authRoute, {
  id: "loggedIn",
  beforeLoad: Effect.fnUntraced(function* () {
    const session = yield* (yield* CurrentSession).get
    if (Option.isNone(session)) return yield* Route.redirect(loginRoute)
    return { session: session.value }
  }),
})

export const dashboardRoute = Route.make(loggedInRoute, {
  path: "dashboard",
  meta: () => ({ title: "Dashboard | Auth" }),
})

export const settingsRoute = Route.make(loggedInRoute, {
  path: "settings",
  meta: () => ({ title: "Settings | Auth" }),
})
