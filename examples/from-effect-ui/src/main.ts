import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import { Auth } from "./auth/Login.ts"
import { CurrentSession, SessionStore } from "./auth/Session.ts"
import { pages } from "./pages.ts"
import { rootRoute } from "./routes.ts"

/** Every example's services in one Layer (effect/ui: one `BrowserHost.mount` per app). */
export const services = Layer.mergeAll(Auth.layer, CurrentSession.layer).pipe(
  Layer.provideMerge(SessionStore.layer),
)

const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(Router.layer({ root: rootRoute, pages })),
  Layer.provide([History.layerBrowser, Reactivity.layer, services]),
  Layer.provide(KeyValueStore.layerStorage(() => localStorage)),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
