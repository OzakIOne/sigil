// `scene.run` gets an Effect needing a service the scene does not have (SIGIL_MISSING_SERVICE).
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { h } from "sigil/dom"
import { Scene } from "sigil/test"
import { Notes } from "./notes.ts"

it.effect("the title", () =>
  Effect.gen(function* () {
    const scene = yield* Scene.make(h.p("hello"))
    yield* scene.run(Notes.use((notes) => notes.title(1)))
  }).pipe(Effect.scoped),
)
