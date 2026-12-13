import { Effect, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Router } from "sigil/router"
import { applyWrite, normalize, type Todos, Write } from "./Todo.ts"
import { TodoWrites } from "./Todos.ts"

/**
 * The page's state: the writes on their way, oldest first, the todo being
 * edited and the last refusal. What the server sent is the route's loader
 * data, not a copy here: the page shows `pending` applied to it (`shown`), so
 * a write shows at once (optimistic) and a refused one disappears with the
 * `Refused` transition. `Sending` sends `pending[0]`; the next write waits
 * its turn, so the server sees them in the user's order.
 */

const fields = {
  pending: Schema.Array(Write),
  editing: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
}

export const TodosState = State({ Idle: fields, Sending: fields })
export type TodosState = typeof TodosState.Type

export const TodosEvent = Event({
  /** A change the user made: sent to the server, shown until it answers. */
  Write: { write: Write },
  Edit: { id: Schema.String },
  CancelEdit: {},
  /** The server took the head write (the router has its new list). */
  Sent: {},
  Refused: { reason: Schema.String },
})
export type TodosEvent = typeof TodosEvent.Type

/** The list the page shows: the writes on their way, applied to what the server sent. */
export const shown = (saved: Todos, state: TodosState): Todos =>
  state.pending.reduce(applyWrite, saved)

/** Leaves editing when the edited todo was renamed or removed. */
const editingAfter = (state: TodosState, write: Write) =>
  (write._tag === "Rename" || write._tag === "Remove") &&
  write.id === state.editing
    ? null
    : state.editing

interface Fields {
  readonly pending: ReadonlyArray<Write>
  readonly editing: string | null
  readonly error: string | null
}

/** `Idle` when nothing is left to send, else `Sending`. */
const settle = (fields: Fields): TodosState =>
  fields.pending.length === 0
    ? TodosState.Idle(fields)
    : TodosState.Sending(fields)

const both = [TodosState.Idle, TodosState.Sending] as const

export const todosMachine = Machine.make({
  name: "todos",
  state: TodosState,
  event: TodosEvent,
  initial: TodosState.Idle({ pending: [], editing: null, error: null }),
})
  // A write joins the queue. From `Idle` it starts `Sending`; in `Sending` it
  // waits behind the one being sent (same state, so the running task goes on).
  .on(both, TodosEvent.Write, ({ state, event }) => {
    const write = normalize(event.write)
    if (write === undefined) return state
    return settle({
      pending: [...state.pending, write],
      editing: editingAfter(state, write),
      error: null,
    })
  })
  .on(both, TodosEvent.Edit, ({ state, event }) => ({
    ...state,
    editing: event.id,
  }))
  .on(both, TodosEvent.CancelEdit, ({ state }) => ({ ...state, editing: null }))
  // The server took the head write; the next one, if any, is sent by a new
  // run of the task (`reenter`).
  .reenter(TodosState.Sending, TodosEvent.Sent, ({ state }) =>
    settle({ ...state, pending: state.pending.slice(1) }),
  )
  // The server refused it: it disappears from the page, and the user is told.
  .reenter(TodosState.Sending, TodosEvent.Refused, ({ state, event }) =>
    settle({ ...state, pending: state.pending.slice(1), error: event.reason }),
  )
  .task(
    TodosState.Sending,
    Effect.fnUntraced(function* ({ state }) {
      const writes = yield* TodoWrites
      const router = yield* Router
      const answer = yield* writes.send(
        state.pending[0]!,
        router.location().href,
      )
      // The route's data becomes the server's list (writes are idempotent, so
      // the head write still pending until `Sent` shows once).
      yield* router.apply(answer.state)
    }),
    {
      onSuccess: () => TodosEvent.Sent,
      onFailure: (error) => TodosEvent.Refused({ reason: error.reason }),
    },
  )
