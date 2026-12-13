import { BrowserRuntime } from "@effect/platform-browser"
import { Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { render } from "sigil/dom"
import { layerCrossTab } from "sigil/live"
import { History, Router, RouterView } from "sigil/router"
import "./app.css"
import { Notes } from "./Notes.ts"
import { app } from "./pages.tsx"

/**
 * SolidStart keeps the notes on the server; this port keeps them in the
 * browser (localStorage), and a write in one tab reloads the others
 * (`layerCrossTab`), as the server's data would.
 */
const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(Router.layer(app)),
  Layer.provide([History.layerBrowser, Notes.layer]),
  Layer.provide(layerCrossTab()),
  Layer.provide(KeyValueStore.layerStorage(() => localStorage)),
)

Layer.launch(App).pipe(BrowserRuntime.runMain)
