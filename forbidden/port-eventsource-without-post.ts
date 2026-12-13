// A port with outgoing messages read over server-sent events, without saying where they go: `post` is required (TS2554).
import { Port } from "sigil/port"
import { chat } from "./notes.ts"

export const app = Port.layerEventSource(chat, "/chat")
