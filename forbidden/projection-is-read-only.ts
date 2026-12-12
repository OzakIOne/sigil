// Writing to a projection: `Projected` makes every property readonly (TS2540); send the machine an event.
import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { useMachine } from "sigil/machine"

const NoteState = State({ Shown: { title: Schema.String } })
const NoteEvent = Event({ Rename: { title: Schema.String } })
const note = Machine.make({
  state: NoteState,
  event: NoteEvent,
  initial: NoteState.Shown({ title: "draft" }),
})

export const rename = Effect.gen(function* () {
  const handle = yield* useMachine(note)
  // A mutable shape: only `Projected` makes it readonly.
  const draft = handle.project((state): { title: string } => ({ ...state }))
  draft().title = "final"
})
