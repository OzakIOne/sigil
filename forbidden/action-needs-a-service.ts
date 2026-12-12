// An `action` handler reads a service that nothing provides to `render` (SIGIL_MISSING_SERVICE).
import { Effect } from "effect"
import { component, h, render } from "sigil/dom"
import { action } from "sigil/signal"
import { Notes } from "./notes.ts"

const Save = component(() =>
  Effect.gen(function* () {
    const save = yield* action((id: number) =>
      Notes.use((notes) => notes.title(id)),
    )
    return h.button({ onClick: () => save.run(1) }, "Save")
  }),
)

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(Save(), el)))
