import { Effect, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Port } from "sigil/port"
import {
  applyWrite,
  Board,
  emptyBoard,
  Member,
  Write,
  whereOf,
} from "./types.ts"
import { boardPort } from "./wire.ts"

/**
 * The board's state, one machine. The server's board is `server`, exactly as
 * the stream last sent it. A write the user makes is added to `pending` and
 * shown at once: what the page shows is `server` with every pending write
 * applied on top (`shown`). Writes go to the server one at a time, in order:
 * `.each` runs the first pending write while the connection is open. A
 * write leaves `pending` when the server's board lists its id in `applied`
 * (it landed: the server's board already shows it, so nothing moves), when
 * the server refuses it, or when neither came within `CONFIRM_MS` of sending
 * it (the overlay goes, and the card slides back, with the list saying why);
 * then the next one is sent. A cut interrupts the write on its way, and the
 * reopened connection sends it again (the board ignores a write it already
 * applied). The port is the machine's background work: it lives as long as
 * the actor, through every state, so the connection stays open.
 */

/** How long a sent write may wait for the board to apply or refuse it. */
export const CONFIRM_MS = 10_000

const Errors = Schema.Record(Schema.String, Schema.String)

export const BoardState = State({
  Loading: { me: Member, link: Port.Status },
  Live: {
    me: Member,
    server: Board,
    /** The writes the board has not confirmed yet, in the order they were made. */
    pending: Schema.Array(Write),
    /** The last refusal, per list (or `"board"`). */
    errors: Errors,
    link: Port.Status,
  },
})
export type BoardState = typeof BoardState.Type

export const BoardEvent = Event({
  /** The server's board, from the stream. */
  Received: { board: Board },
  /** The user changed something. */
  Change: { write: Write },
  /** The server refused the write. */
  Refused: { mutation: Schema.String, message: Schema.String },
  /** The write was sent, and the board did not apply or refuse it in time. */
  Unconfirmed: { mutation: Schema.String },
  /** Where the connection is. */
  Link: { status: Port.Status },
})

type Live = Extract<BoardState, { readonly _tag: "Live" }>

/** The pending write `mutation` goes, and its list (or the board) says why. */
const drop = (state: Live, mutation: string, message: string): BoardState => {
  const dropped = state.pending.find((write) => write.mutation === mutation)
  if (dropped === undefined) return state
  return BoardState.Live({
    ...state,
    pending: state.pending.filter((write) => write !== dropped),
    errors: { ...state.errors, [whereOf(dropped)]: message },
  })
}

const withoutError = (errors: Live["errors"], where: string) => {
  if (!(where in errors)) return errors
  const { [where]: _, ...rest } = errors
  return rest
}

/** What the page shows: the server's board with the pending writes on top. */
export const shown = (state: BoardState): Board =>
  state._tag === "Loading"
    ? emptyBoard
    : state.pending.reduce(applyWrite, state.server)

export const boardMachine = Machine.make({
  name: "board",
  state: BoardState,
  event: BoardEvent,
  initial: (me: Member) => BoardState.Loading({ me, link: "Connecting" }),
})
  .background(({ self }) =>
    boardPort.listen(self, (message) =>
      message._tag === "Board"
        ? BoardEvent.Received({ board: message.board })
        : BoardEvent.Refused(message),
    ),
  )
  .background(({ self }) =>
    boardPort.status(self, (status) => BoardEvent.Link({ status })),
  )
  .on(BoardState.Loading, BoardEvent.Link, ({ state, event }) =>
    BoardState.Loading({ ...state, link: event.status }),
  )
  .on(BoardState.Live, BoardEvent.Link, ({ state, event }) =>
    BoardState.Live({ ...state, link: event.status }),
  )
  .on(BoardState.Loading, BoardEvent.Received, ({ state, event }) =>
    BoardState.Live({
      me: state.me,
      server: event.board,
      pending: [],
      errors: {},
      link: state.link,
    }),
  )
  // A write the board carries is confirmed, sent or not: its effect is in `server` now.
  .on(BoardState.Live, BoardEvent.Received, ({ state, event }) =>
    BoardState.Live({
      ...state,
      server: event.board,
      pending: state.pending.filter(
        (write) => !event.board.applied.includes(write.mutation),
      ),
    }),
  )
  // A write already pending (same id) is not added twice.
  .on(BoardState.Live, BoardEvent.Change, ({ state, event }) =>
    state.pending.some((write) => write.mutation === event.write.mutation)
      ? state
      : BoardState.Live({
          ...state,
          pending: [...state.pending, event.write],
          errors: withoutError(state.errors, whereOf(event.write)),
        }),
  )
  // A refusal comes on the board's stream: the write goes, the list says why.
  .on(BoardState.Live, BoardEvent.Refused, ({ state, event }) =>
    drop(state, event.mutation, event.message),
  )
  .on(BoardState.Live, BoardEvent.Unconfirmed, ({ state, event }) =>
    drop(state, event.mutation, "Not saved: the board did not answer"),
  )
  // The first pending write, while the connection is open: it leaves the
  // list once confirmed, refused or unconfirmed (interrupting its wait), and
  // the next one starts. A cut empties the list; opening again sends it anew.
  .each(BoardState.Live, {
    name: "send-write",
    items: (state) => (state.link === "Open" ? state.pending.slice(0, 1) : []),
    key: (write) => write.mutation,
    run: Effect.fnUntraced(function* ({ state, item }) {
      yield* Effect.forkScoped(
        boardPort.send({ client: state.me.id, write: item }),
        { startImmediately: true },
      )
      yield* Effect.sleep(CONFIRM_MS)
      return BoardEvent.Unconfirmed({ mutation: item.mutation })
    }),
  })
