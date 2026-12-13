// A port with outgoing messages served without handling them: `receive` is required (TS2345).
import { Stream } from "effect"
import { Port } from "sigil/port"
import { chat } from "./notes.ts"

export const routes = Port.serve(chat, {
  path: "/chat",
  events: () => Stream.empty,
})
