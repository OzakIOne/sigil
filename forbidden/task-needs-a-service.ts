// A machine's `.task` reads a service that nothing provides to `render` (SIGIL_MISSING_SERVICE).
import { Effect, Schema } from "effect"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"
import { Event, Machine, State, useMachine } from "sigil/machine"
import { Notes } from "./notes.ts"

const SaveState = State({ Idle: {}, Saving: { id: Schema.Number } })
const SaveEvent = Event({ Save: {}, Saved: {} })
const saver = Machine.make({
  name: "saver",
  state: SaveState,
  event: SaveEvent,
  initial: SaveState.Idle,
})
  .on(SaveState.Idle, SaveEvent.Save, () => SaveState.Saving({ id: 1 }))
  .task(
    SaveState.Saving,
    ({ state }) => Notes.use((notes) => notes.title(state.id)),
    { onSuccess: () => SaveEvent.Saved },
  )
  .on(SaveState.Saving, SaveEvent.Saved, () => SaveState.Idle)

const Save = component(() =>
  Effect.gen(function* () {
    const save = yield* useMachine(saver)
    return h.button({ onClick: () => save.send.Save() }, "Save")
  }),
)

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(Save(), el)))
