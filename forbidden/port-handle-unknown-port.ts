// JS land reads a port the app does not have: `app.ports` holds one handle per port given to `Port.app` (TS2339).
import { Port } from "sigil/port"
import { chat } from "./notes.ts"

const app = Port.app(chat)

export const stop = app.ports.presence.subscribe(() => {})
