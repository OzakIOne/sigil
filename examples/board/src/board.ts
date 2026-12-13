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
 * applied on top (`shown`). Writes go to the server one at a time, from
 * `Syncing`'s task. A write leaves `pending` when the server's board lists
 * its id in `applied` (it landed: the server's board already shows it, so
 * nothing moves) or when the server refuses it (the overlay goes, and the
 * card slides back). The port is the machine's background work: it lives
 * as long as the actor, through every state, so the connection stays open.
 * `link` is where the connection is; when it opens again after a cut, the
 * writes it has not confirmed are sent again (the board ignores a write it
 * already applied), so a write POSTed while it was down is not lost.
 */

const Pending = Schema.Struct({ write: Write, sent: Schema.Boolean })
type Pending = typeof Pending.Type
const Errors = Schema.Record(Schema.String, Schema.String)

const fields = {
  me: Member,
  server: Board,
  pending: Schema.Array(Pending),
  /** The last refusal, per list (or `"board"`). */
  errors: Errors,
  link: Port.Status,
}

export const BoardState = State({
  Loading: { me: Member, link: Port.Status },
  /** Every write is sent (some may wait for the board to carry them). */
  Synced: fields,
  /** The first unsent write is on its way. */
  Syncing: fields,
})
export type BoardState = typeof BoardState.Type

export const BoardEvent = Event({
  /** The server's board, from the stream. */
  Received: { board: Board },
  /** The user changed something. */
  Change: { write: Write },
  /** The server took the write (its effect arrives on the stream). */
  Sent: { mutation: Schema.String },
  /** The server refused the write. */
  Refused: { mutation: Schema.String, message: Schema.String },
  /** Where the connection is. */
  Link: { status: Port.Status },
})

type Shown = Extract<BoardState, { readonly _tag: "Synced" | "Syncing" }>
type Fields = Omit<Shown, "_tag">

/** Syncing while a write is still unsent, Synced once every one is. */
const next = (state: Fields): BoardState =>
  state.pending.some((p) => !p.sent)
    ? BoardState.Syncing(state)
    : BoardState.Synced(state)

const same = (state: Shown, fields: Fields): BoardState =>
  state._tag === "Syncing"
    ? BoardState.Syncing(fields)
    : BoardState.Synced(fields)

const withoutError = (errors: Fields["errors"], where: string) => {
  if (!(where in errors)) return errors
  const { [where]: _, ...rest } = errors
  return rest
}

/** What the page shows: the server's board with the pending writes on top. */
export const shown = (state: BoardState): Board =>
  state._tag === "Loading"
    ? emptyBoard
    : state.pending.reduce(
        (board, pending) => applyWrite(board, pending.write),
        state.server,
      )

const firstUnsent = (pending: ReadonlyArray<Pending>) =>
  pending.find((p) => !p.sent)!.write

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
  // Open again after a cut: the writes not confirmed yet are sent again.
  .on(
    [BoardState.Synced, BoardState.Syncing],
    BoardEvent.Link,
    ({ state, event }) =>
      event.status === "Open" && state.link !== "Open"
        ? next({
            ...state,
            link: event.status,
            pending: state.pending.map((p) => ({ ...p, sent: false })),
          })
        : same(state, { ...state, link: event.status }),
  )
  .on(BoardState.Loading, BoardEvent.Received, ({ state, event }) =>
    BoardState.Synced({
      me: state.me,
      server: event.board,
      pending: [],
      errors: {},
      link: state.link,
    }),
  )
  // A write the board carries is confirmed, sent or not: its effect is in `server` now.
  .on(
    [BoardState.Synced, BoardState.Syncing],
    BoardEvent.Received,
    ({ state, event }) =>
      same(state, {
        ...state,
        server: event.board,
        pending: state.pending.filter(
          (p) => !event.board.applied.includes(p.write.mutation),
        ),
      }),
  )
  .on(BoardState.Synced, BoardEvent.Change, ({ state, event }) =>
    BoardState.Syncing({
      ...state,
      pending: [...state.pending, { write: event.write, sent: false }],
      errors: withoutError(state.errors, whereOf(event.write)),
    }),
  )
  .on(BoardState.Syncing, BoardEvent.Change, ({ state, event }) =>
    BoardState.Syncing({
      ...state,
      pending: [...state.pending, { write: event.write, sent: false }],
      errors: withoutError(state.errors, whereOf(event.write)),
    }),
  )
  // Reenter: the task starts again, on the next unsent write.
  .reenter(BoardState.Syncing, BoardEvent.Sent, ({ state, event }) =>
    next({
      ...state,
      pending: state.pending.map((p) =>
        p.write.mutation === event.mutation ? { ...p, sent: true } : p,
      ),
    }),
  )
  // A refusal comes on the board's stream: the write goes, the list says why.
  .on(
    [BoardState.Synced, BoardState.Syncing],
    BoardEvent.Refused,
    ({ state, event }) => {
      const refused = state.pending.find(
        (p) => p.write.mutation === event.mutation,
      )
      if (refused === undefined) return state
      return same(state, {
        ...state,
        pending: state.pending.filter((p) => p !== refused),
        errors: { ...state.errors, [whereOf(refused.write)]: event.message },
      })
    },
  )
  .task(
    BoardState.Syncing,
    ({ state }) => {
      const write = firstUnsent(state.pending)
      return boardPort
        .send({ client: state.me.id, write })
        .pipe(Effect.as(write.mutation))
    },
    { onSuccess: (mutation) => BoardEvent.Sent({ mutation }) },
  )
