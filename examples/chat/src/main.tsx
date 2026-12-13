import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import "./app.css"
import { rootRoute } from "./chat.ts"
import { pages } from "./pages.tsx"
import { layerChat } from "./wire.ts"

/** The only wiring: one Layer. */
Layer.launch(
  Layer.effectDiscard(
    render(RouterView(), document.getElementById("app")!),
  ).pipe(
    Layer.provide(Router.layer({ root: rootRoute, pages })),
    Layer.provide([History.layerBrowser, layerChat, Reactivity.layer]),
  ),
).pipe(BrowserRuntime.runMain)
