// A task sends out a message of the incoming type: `port.send` takes only the `outgoing` Schema's type (TS2322).
import { chat } from "./notes.ts"

export const reply = chat.send({ _tag: "Said", text: "hi" })
