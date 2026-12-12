import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { KeyValueStore } from "effect/persistence"

export class Todo extends Schema.Class<Todo>("Todo")({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Boolean,
}) {}

const Todos = Schema.Array(Todo)
const store = KeyValueStore.KeyValueStore.use((kv) =>
  Effect.succeed(KeyValueStore.toSchemaStore(kv, Todos)),
)

/** The saved list; a missing or corrupt entry is an empty list. The route's loader. */
export const load = store.pipe(
  Effect.flatMap((todos) => todos.get("todos")),
  Effect.map((saved) => (saved._tag === "Some" ? saved.value : [])),
  Effect.orElseSucceed((): ReadonlyArray<Todo> => []),
)

export const TodosState = State({
  Shown: { todos: Todos, editing: Schema.NullOr(Schema.Number) },
})
export type TodosState = typeof TodosState.Type

export const TodosEvent = Event({
  Add: { title: Schema.String },
  Toggle: { id: Schema.Number },
  Edit: { id: Schema.Number },
  CancelEdit: {},
  Rename: { id: Schema.Number, title: Schema.String },
  Remove: { id: Schema.Number },
  ToggleAll: { done: Schema.Boolean },
  ClearDone: {},
})
export type TodosEvent = typeof TodosEvent.Type

const shown = (state: TodosState, todos: ReadonlyArray<Todo>) =>
  TodosState.Shown.with(state, { todos })
const update = (state: TodosState, id: number, f: (todo: Todo) => Todo) =>
  shown(
    state,
    state.todos.map((todo) => (todo.id === id ? f(todo) : todo)),
  )
const without = (state: TodosState, keep: (todo: Todo) => boolean) =>
  shown(state, state.todos.filter(keep))

/**
 * The todo list: the machine is its only writer. A change re-enters `Shown`,
 * which restarts its spawned save, so the latest list is the one written.
 * Editing a title is state too (`editing`), so it is not saved.
 */
export const todosMachine = Machine.make({
  state: TodosState,
  event: TodosEvent,
  initial: (todos: ReadonlyArray<Todo>) =>
    TodosState.Shown({ todos, editing: null }),
})
  .reenterWhen(
    TodosState.Shown,
    TodosEvent.Add,
    ({ event }) => event.title.trim() !== "",
    ({ state, event }) =>
      shown(state, [
        ...state.todos,
        new Todo({
          id: Math.max(0, ...state.todos.map((todo) => todo.id)) + 1,
          title: event.title.trim(),
          done: false,
        }),
      ]),
  )
  .reenter(TodosState.Shown, TodosEvent.Toggle, ({ state, event }) =>
    update(state, event.id, (todo) => new Todo({ ...todo, done: !todo.done })),
  )
  .on(TodosState.Shown, TodosEvent.Edit, ({ state, event }) =>
    TodosState.Shown.with(state, { editing: event.id }),
  )
  .on(TodosState.Shown, TodosEvent.CancelEdit, ({ state }) =>
    TodosState.Shown.with(state, { editing: null }),
  )
  .reenter(TodosState.Shown, TodosEvent.Rename, ({ state, event }) => {
    const title = event.title.trim()
    const next =
      title === ""
        ? without(state, (todo) => todo.id !== event.id)
        : update(state, event.id, (todo) => new Todo({ ...todo, title }))
    return TodosState.Shown.with(next, { editing: null })
  })
  .reenter(TodosState.Shown, TodosEvent.Remove, ({ state, event }) =>
    without(state, (todo) => todo.id !== event.id),
  )
  .reenter(TodosState.Shown, TodosEvent.ToggleAll, ({ state, event }) =>
    shown(
      state,
      state.todos.map((todo) => new Todo({ ...todo, done: event.done })),
    ),
  )
  .reenter(TodosState.Shown, TodosEvent.ClearDone, ({ state }) =>
    without(state, (todo) => !todo.done),
  )
  .spawn(
    TodosState.Shown,
    ({ state }) =>
      store.pipe(
        Effect.flatMap((todos) => todos.set("todos", state.todos)),
        Effect.ignore,
      ),
    { name: "save" },
  )
