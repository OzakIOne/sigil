// A scene's router layer comes before the layer its loader needs (SIGIL_MISSING_SERVICE).
import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { h } from "sigil/dom"
import { Route, Router, RouterView } from "sigil/router"
import { Scene } from "sigil/test"
import { Notes, rootRoute } from "./notes.ts"

const titleRoute = Route.make(rootRoute, {
  path: "title",
  loader: () => Notes.use((notes) => notes.title(1)),
})
const pages = [Route.page(titleRoute, (match) => h.h1(match.data))]
const notes = Layer.succeed(Notes, { title: (id) => Effect.succeed(`${id}`) })

it.effect("the title", () =>
  Effect.scoped(
    Scene.make(RouterView(), {
      layers: [Router.layer({ root: rootRoute, pages }), notes],
    }),
  ),
)
