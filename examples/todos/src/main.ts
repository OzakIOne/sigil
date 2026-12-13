import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { History, Route, Router, RouterView } from "sigil/router"
import { rootRoute, todosRoute } from "./routes.ts"
import { TodoPage } from "./TodoPage.ts"

const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(
    Router.layer({
      root: rootRoute,
      pages: [Route.page(todosRoute, TodoPage)],
    }),
  ),
  Layer.provide([History.layerBrowser, Reactivity.layer]),
  Layer.provide(KeyValueStore.layerStorage(() => localStorage)),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
