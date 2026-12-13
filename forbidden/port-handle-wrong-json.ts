// JS land sends the app a message of another shape: a port handle's `send` takes the encoded `incoming` type (TS2322).
import { Port } from "sigil/port"
import { chat } from "./notes.ts"

const app = Port.app(chat)

export const sent = app.ports.chat.send({ _tag: "Said", text: 1 })
