// A state reads a field incoming messages do not have: `listen` gives the decoded `incoming` type (TS2339).
import type { Port } from "sigil/port"
import { chat } from "./notes.ts"

declare const self: Port.Listener<string>

export const listening = chat.listen(self, (message) => message.from)
