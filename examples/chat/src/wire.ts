import { Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { Port } from "sigil/port"
import { ThreadView, Threads } from "./types.ts"

/**
 * The wire, one port. What comes in: the list of conversations and each
 * thread, again after every change, and the answers to this tab's writes,
 * keyed by the id the tab minted (`Accepted` with the thread a first message
 * made, `Refused` with why). What goes out: a message, Stop and Retry on a
 * reply, and `Watch`, which asks for a thread now (a page that opens one).
 */
export const ChatIn = Schema.Union([
  Schema.TaggedStruct("Threads", { threads: Threads }),
  Schema.TaggedStruct("Thread", { id: Schema.String, view: ThreadView }),
  Schema.TaggedStruct("Accepted", {
    id: Schema.String,
    threadId: Schema.String,
  }),
  Schema.TaggedStruct("Refused", {
    id: Schema.String,
    message: Schema.String,
  }),
])
export type ChatIn = typeof ChatIn.Type

export const ChatOut = Schema.Union([
  Schema.TaggedStruct("Send", {
    /** null from the front page: the server makes the thread. */
    threadId: Schema.NullOr(Schema.String),
    /** Minted by the tab, so its bubble steps aside when the server's row has it. */
    id: Schema.String,
    text: Schema.String,
  }),
  Schema.TaggedStruct("Stop", { replyId: Schema.String }),
  Schema.TaggedStruct("Retry", { replyId: Schema.String }),
  Schema.TaggedStruct("Watch", { threadId: Schema.String }),
])
export type ChatOut = typeof ChatOut.Type

export const chatPort = Port.make({
  name: "chat",
  incoming: ChatIn,
  outgoing: ChatOut,
})

/** Where the chat is served (`Port.serve` in server.ts). */
export const chatPath = "/api/chat"

/** The app's side: the chat's events, writes POSTed to the same path. */
export const layerChat = Port.layerEventSource(chatPort, chatPath, {
  post: chatPath,
}).pipe(Layer.provide(FetchHttpClient.layer))
