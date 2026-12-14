// A state's `listen` maps a message to something that is not its machine's event: only an event, or `undefined` to skip it, is taken (TS2322).
import type { Port } from "sigil/port"
import { chat } from "./notes.ts"

declare const self: Port.Listener<{ readonly _tag: "Heard" }>

export const listening = chat.listen(self, (message) => message.text)
