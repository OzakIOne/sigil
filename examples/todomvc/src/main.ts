import { BrowserRuntime } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { hydrate, provideService, render } from "sigil/dom"
import { follow } from "sigil/live"
import { History, Router, RouterView } from "sigil/router"
import "./app.css"
import { app } from "./pages.ts"
import { TodoList, TodoWrites } from "./Todos.ts"

/**
 * The browser: the server rendered the page and embedded its loader data,
 * so the router starts from it (no loader runs) and `hydrate` adopts the
 * server's nodes. After that, writes go to `/api/todos`, and `/live` tells
 * this page about other pages' writes.
 */
const state = Router.readState()

const App = Layer.effectDiscard(
  Effect.gen(function* () {
    const container = document.getElementById("app")!
    // `renderPage` drew `provideService(RouterView(), Router, router)`, and
    // hydrating adopts nodes region by region: the browser must build the
    // same regions, so it wraps the view the same way.
    const router = yield* Router
    // The first navigation commits asynchronously, even from the server's
    // state; hydrating before it would draw an empty page over the server's.
    yield* router.settled
    const view = provideService(RouterView(), Router, router)
    yield* (state === undefined ? render : hydrate)(view, container)
    yield* Effect.forkScoped(
      follow("/live", { lastEventId: state?.live }).pipe(Effect.ignore),
    )
  }),
).pipe(
  Layer.provide(Router.layer(state === undefined ? app : { ...app, state })),
  Layer.provide([TodoList.layerHttp, TodoWrites.layerHttp]),
  Layer.provide([
    History.layerBrowser,
    Reactivity.layer,
    FetchHttpClient.layer,
  ]),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
