import { Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { Port } from "sigil/port"
import { Board, type Member, Write } from "./types.ts"

/**
 * The wire, one port. What comes in: the whole board after every change
 * (holding the connection open is being present), and a refusal of one of
 * this tab's writes. What goes out: a write, with the tab that made it. A
 * write answers nothing: what it did arrives as the next board.
 */
export const BoardMessage = Schema.Union([
  Schema.TaggedStruct("Board", { board: Board }),
  Schema.TaggedStruct("Refused", {
    mutation: Schema.String,
    message: Schema.String,
  }),
])
export type BoardMessage = typeof BoardMessage.Type

export const BoardWrite = Schema.Struct({ client: Schema.String, write: Write })

export const boardPort = Port.make({
  name: "board",
  incoming: BoardMessage,
  outgoing: BoardWrite,
})

/** Where the board is served (`Port.serve` in server.ts). */
export const boardPath = "/api/board"

/** The app's side: the board's events for `me`, writes POSTed to the same path. */
export const layerBoard = (me: Member) =>
  Port.layerEventSource(
    boardPort,
    `${boardPath}?client=${me.id}&name=${encodeURIComponent(me.name)}`,
    { post: boardPath },
  ).pipe(Layer.provide(FetchHttpClient.layer))
