import { Effect } from "effect"
import { SecureRandom } from "effect/crypto"
import { h } from "sigil/dom"
import { component, For, Show } from "sigil/render"
import { type Projected, type Senders, useMachine } from "sigil/machine"
import { Link, type Route } from "sigil/router"
import { type Accessor, computed, untrack } from "sigil/signal"
import {
  addTodo,
  clearCompleted,
  removeTodo,
  toggleAll,
  toggleTodo,
} from "./api.ts"
import { type Filter, passes, type Todo } from "./Todo.ts"
import { shown, type TodosEvent, todosMachine } from "./machine.ts"
import { todosRoute } from "./routes.ts"

/**
 * TodoMVC, ported from SolidStart's fixture. Every change is a form of its
 * server function (`api.ts`), so the page works before (or without) its
 * script: the form posts, the server applies the write and sends the page
 * back. With the script, a submit is an event of the page's machine instead,
 * which shows the write at once and sends it.
 */

const hidden = (name: string, value: string | Accessor<string>) =>
  h.input({ type: "hidden", name, value })

/** A form inside a row's layout: its controls are laid out as the row's own. */
const inline = { display: "contents" }

const TodoItem = component(
  (props: {
    readonly todo: Projected<Todo>
    readonly editing: Accessor<boolean>
    readonly pending: Accessor<boolean>
    readonly send: Senders<TodosEvent>
  }) => {
    const { todo, send } = props
    const { id } = todo
    return h.li(
      {
        class: [
          "todo",
          () => props.editing() && "editing",
          () => todo.completed && "completed",
          () => props.pending() && "pending",
        ],
      },
      h.div(
        { class: "view" },
        h.form(
          {
            style: inline,
            ...toggleTodo.form((input) =>
              send.Write({ write: { _tag: "Toggle", ...input } }),
            ),
          },
          hidden("id", id),
          hidden("completed", () => String(!todo.completed)),
          h.button(
            {
              type: "submit",
              class: "toggle",
              "aria-label": () =>
                `Mark ${todo.title} as ${todo.completed ? "active" : "complete"}`,
              "aria-pressed": () => String(todo.completed),
            },
            () => (todo.completed ? "✔" : "○"),
          ),
        ),
        h.label({ onDblClick: () => send.Edit({ id }) }, () => todo.title),
        h.form(
          {
            style: inline,
            ...removeTodo.form((input) =>
              send.Write({ write: { _tag: "Remove", ...input } }),
            ),
          },
          hidden("id", id),
          h.button({
            type: "submit",
            class: "destroy",
            "aria-label": () => `Delete ${todo.title}`,
          }),
        ),
      ),
      Show({
        when: props.editing,
        children: h.input({
          class: "edit",
          "aria-label": () => `Edit ${todo.title}`,
          value: untrack(() => todo.title),
          ref: (input) => queueMicrotask(() => input.focus()),
          onKeyDown: (event) => {
            if (event.key === "Escape") send.CancelEdit()
            if (event.key === "Enter") event.currentTarget.blur()
          },
          onBlur: (event) => {
            // Escape already left editing: its blur is not a rename.
            if (!props.editing()) return
            const title = event.currentTarget.value
            if (title === todo.title) send.CancelEdit()
            else send.Write({ write: { _tag: "Rename", id, title } })
          },
        }),
      }),
    )
  },
)

/** A filter link: `data-status="active"` when the URL shows that filter (`all` is the default, so `/`). */
const FilterLink = (filter: Filter, label: string) =>
  h.li(Link({ to: todosRoute, search: { show: filter }, children: label }))

export const TodoPage = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof todosRoute>,
) {
  const list = yield* useMachine(todosMachine)
  const { send } = list
  let field: HTMLInputElement | undefined
  const show = () => match.search().show
  // The loader data (the server's list: a single-flight answer, another tab's
  // write over the live channel) with the writes still on their way on top.
  const todos = match.project((saved) => shown(saved, list.state()))
  const visible = computed(() => todos().filter((todo) => passes(show(), todo)))
  const editing = list.select((state) => state.editing)
  const pendingIds = list.select((state) =>
    state.pending.flatMap((write) => ("id" in write ? [write.id] : [])),
  )
  const total = () => todos().length
  const left = computed(() => todos().filter((todo) => !todo.completed).length)
  const completed = () => total() - left()
  return h.section(
    { class: "todoapp" },
    h.header(
      { class: "header" },
      h.h1("todos"),
      h.form(
        {
          ...addTodo.form((input) => {
            send.Write({
              write: {
                _tag: "Add",
                id: SecureRandom.uuidV4Unsafe(),
                title: input.title,
              },
            })
            if (field !== undefined) field.value = ""
          }),
        },
        h.input({
          class: "new-todo",
          name: "title",
          "aria-label": "New todo",
          placeholder: "What needs to be done?",
          autofocus: true,
          ref: (input) => {
            field = input
          },
        }),
      ),
    ),
    Show({
      when: list.select((state) => state.error !== null),
      children: h.p({ role: "alert", class: "error" }, () =>
        String(list.state().error),
      ),
    }),
    h.section(
      { class: "main" },
      Show({
        when: () => total() > 0,
        children: h.form(
          {
            ...toggleAll.form((input) =>
              send.Write({ write: { _tag: "ToggleAll", ...input } }),
            ),
          },
          hidden("completed", () => String(left() > 0)),
          h.button(
            {
              type: "submit",
              class: () => `toggle-all ${left() === 0 ? "checked" : ""}`,
              "aria-label": "Mark all as complete",
              "aria-pressed": () => String(left() === 0),
            },
            "❯",
          ),
        ),
      }),
      h.ul(
        { class: "todo-list", "aria-label": "Todos" },
        For({
          each: visible,
          children: (todo) =>
            TodoItem({
              todo,
              send,
              editing: () => editing() === todo.id,
              pending: () => pendingIds().includes(todo.id),
            }),
        }),
      ),
    ),
    Show({
      when: () => total() > 0,
      children: h.footer(
        { class: "footer" },
        h.span({ class: "todo-count" }, h.strong(left), () =>
          left() === 1 ? " item left" : " items left",
        ),
        h.ul(
          { class: "filters" },
          FilterLink("all", "All"),
          FilterLink("active", "Active"),
          FilterLink("completed", "Completed"),
        ),
        Show({
          when: () => completed() > 0,
          children: h.form(
            {
              ...clearCompleted.form(() =>
                send.Write({ write: { _tag: "ClearCompleted" } }),
              ),
            },
            h.button(
              { type: "submit", class: "clear-completed" },
              "Clear completed",
            ),
          ),
        }),
      ),
    }),
  )
})
