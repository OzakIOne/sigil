import { Schema } from "effect"

/** The kinds of entries, as a Schema. */
export const Kind = Schema.Literals([
  "navigate",
  "loader",
  "reload",
  "invalidate",
  "actor",
  "transition",
  "diagnostic",
  "port",
])
export type Kind = typeof Kind.Type

/** One event log entry, as a page sends it to the devtools. */
export const Entry = Schema.Struct({
  seq: Schema.Number,
  at: Schema.Number,
  kind: Kind,
  name: Schema.String,
  detail: Schema.Json,
  traceId: Schema.optionalKey(Schema.String),
  spanId: Schema.optionalKey(Schema.String),
})
export type Entry = typeof Entry.Type

/** What `EventLog.layerRemote` posts: new entries of one page. */
export const Batch = Schema.Struct({
  page: Schema.String,
  href: Schema.optionalKey(Schema.String),
  entries: Schema.Array(Entry),
})
export type Batch = typeof Batch.Type

/**
 * What the devtools ask a page to show: the app as it was right after entry
 * `seq`, or (`seq` left out) the live app again.
 */
export const Travel = Schema.Struct({ seq: Schema.optionalKey(Schema.Number) })
export type Travel = typeof Travel.Type

/** What the devtools answer a batch with: the travel requests for that page, oldest first. */
export const BatchReply = Schema.Struct({ travel: Schema.Array(Travel) })
export type BatchReply = typeof BatchReply.Type
