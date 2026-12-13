import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { render } from "sigil/dom"
import { History, Link, Outlet, Route, Router, RouterView } from "sigil/router"
import { NotePage } from "./NotePage.tsx"
import { indexRoute, noteRoute, rootRoute } from "./routes.tsx"

const App = Layer.effectDiscard(
  render(RouterView(), document.getElementById("app")!),
).pipe(
  Layer.provide(
    Router.layer({
      root: rootRoute,
      pages: [
        Route.page(rootRoute, () => (
          <main>
            <Link to={noteRoute} params={{ id: 1 }}>
              Note 1
            </Link>
            <Outlet />
          </main>
        )),
        Route.page(indexRoute, () => <p>Home</p>),
        Route.page(noteRoute, NotePage),
      ],
    }),
  ),
  Layer.provide([History.layerBrowser, Reactivity.layer]),
)

Layer.launch(App).pipe(Effect.runFork)
