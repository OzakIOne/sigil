import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { component, For, h, render } from "sigil/dom"
import { useMachine } from "sigil/machine"

const Todo = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})
const TodosState = State({
  Listing: { draft: Schema.String, todos: Schema.Array(Todo) },
})
const TodosEvent = Event({
  Edit: { text: Schema.String },
  Add: {},
  Toggle: { id: Schema.Number },
  Remove: { id: Schema.Number },
})

let nextId = 1
const todos = Machine.make({
  state: TodosState,
  event: TodosEvent,
  initial: TodosState.Listing({ draft: "", todos: [] }),
})
  .on(TodosState.Listing, TodosEvent.Edit, ({ state, event }) =>
    TodosState.Listing({ ...state, draft: event.text }),
  )
  .on(TodosState.Listing, TodosEvent.Add, ({ state }) => {
    const text = state.draft.trim()
    return text === ""
      ? state
      : TodosState.Listing({
          draft: "",
          todos: [...state.todos, { id: nextId++, text, done: false }],
        })
  })
  .on(TodosState.Listing, TodosEvent.Toggle, ({ state, event }) =>
    TodosState.Listing({
      ...state,
      todos: state.todos.map((todo) =>
        todo.id === event.id ? { ...todo, done: !todo.done } : todo,
      ),
    }),
  )
  .on(TodosState.Listing, TodosEvent.Remove, ({ state, event }) =>
    TodosState.Listing({
      ...state,
      todos: state.todos.filter((todo) => todo.id !== event.id),
    }),
  )

const App = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project((s) => s.todos)
    return h.section(
      h.form(
        {
          onSubmit: (event) => {
            event.preventDefault()
            list.send(TodosEvent.Add)
          },
        },
        h.input({
          value: list.select((s) => s.draft),
          placeholder: "What needs doing?",
          onInput: (event) =>
            list.send(TodosEvent.Edit({ text: event.currentTarget.value })),
        }),
        h.button({ type: "submit" }, "Add"),
      ),
      h.ul(
        For({
          each: items,
          key: (todo) => todo.id,
          children: (todo) =>
            h.li(
              { class: () => (todo.done ? "done" : undefined) },
              h.input({
                type: "checkbox",
                checked: () => todo.done,
                onChange: () => list.send(TodosEvent.Toggle({ id: todo.id })),
              }),
              todo.text,
              h.button(
                {
                  onClick: () => list.send(TodosEvent.Remove({ id: todo.id })),
                },
                "×",
              ),
            ),
        }),
      ),
      h.p(
        list.select((s) => s.todos.filter((todo) => !todo.done).length),
        " left",
      ),
    )
  }),
)

render(App(), document.getElementById("app")!).pipe(
  Effect.andThen(Effect.never),
  Effect.scoped,
  Effect.runFork,
)
