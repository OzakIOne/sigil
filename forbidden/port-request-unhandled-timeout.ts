// A task waits for a port's answer and does not say what a missing answer becomes: `request` fails with `PortTimeout`, so `onFailure` is required (TS2769).
import { Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { chat } from "./notes.ts"

const AskState = State({ Idle: {}, Asking: {} })
const AskEvent = Event({ Answered: { text: Schema.String } })

export const asker = Machine.make({
  name: "asker",
  state: AskState,
  event: AskEvent,
  initial: AskState.Idle,
}).task(
  AskState.Asking,
  () =>
    chat.request(
      { _tag: "Say", text: "hi" },
      { reply: (message) => message.text },
    ),
  { onSuccess: (text) => AskEvent.Answered({ text }) },
)
