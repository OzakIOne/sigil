import { EventLog as Tag, layer } from "./log.ts"
import { layerRemote } from "./remote.ts"

export { Batch, BatchReply, Entry, Kind, Travel } from "./entry.ts"
export { type EventLogShape, type Json, note } from "./log.ts"
export type { RemoteOptions } from "./remote.ts"

/**
 * The event log service: `yield* EventLog` reads it (`entries`, `subscribe`).
 * `EventLog.layer({ capacity })` records in memory; `EventLog.layerRemote({
 * url, page })` also sends the entries to `sigil/devtools`.
 */
export const EventLog = Object.assign(Tag, { layer, layerRemote })
