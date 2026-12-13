// A state reads a field incoming messages do not have: `listen` gives the decoded `incoming` type (TS2339).
import type { Listener } from "sigil/port"
import { chat } from "./notes.ts"

declare const self: Listener<string>

export const listening = chat.listen(self, (message) => message.from)
