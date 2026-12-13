import { Schema } from "effect"

/** What the server keeps and sends: threads and their messages, as data. */
export const Status = Schema.Literals([
  "complete",
  "generating",
  "stopped",
  "failed",
])
export type Status = typeof Status.Type

export const Message = Schema.Struct({
  id: Schema.String,
  role: Schema.Literals(["user", "assistant"]),
  /** Markdown. For a reply being written, the reply so far. */
  text: Schema.String,
  status: Status,
  /** Why it failed, worded by the server. */
  error: Schema.optionalKey(Schema.String),
})
export type Message = typeof Message.Type

export const ThreadSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** A reply is being written in it. */
  generating: Schema.Boolean,
})
export type ThreadSummary = typeof ThreadSummary.Type

export const Threads = Schema.Array(ThreadSummary)

/** One thread as its page shows it; `thread` is null when there is no such thread. */
export const ThreadView = Schema.Struct({
  thread: Schema.NullOr(ThreadSummary),
  messages: Schema.Array(Message),
})
export type ThreadView = typeof ThreadView.Type

export const SendInput = Schema.Struct({
  /** null from the front page: the server makes the thread. */
  threadId: Schema.NullOr(Schema.String),
  /** Minted by the tab, so its bubble steps aside when the server's row has it. */
  id: Schema.String,
  text: Schema.String,
})
export type SendInput = typeof SendInput.Type

export const Sent = Schema.Struct({ threadId: Schema.String })
export const ReplyInput = Schema.Struct({ replyId: Schema.String })
