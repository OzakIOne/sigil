import { Effect } from "effect"
import { SecureRandom } from "effect/crypto"
import { type Child, component, element, For, h, Show } from "sigil/dom"
import { type Projected, type Senders, useMachine } from "sigil/machine"
import { Link, type Route, Router } from "sigil/router"
import { type Accessor, computed, untrack } from "sigil/signal"
import { type Filter, passes, type Todo, type Write } from "./Todo.ts"
import { shown, type TodosEvent, todosMachine } from "./machine.ts"
import { todosRoute } from "./routes.ts"

/**
 * TodoMVC, ported from SolidStart's fixture. Every change is a real form
 * posting to `formPath`, so the page works before (or without) its script:
 * the server applies the write and sends the page back. With the script, a
 * click is an event of the page's machine instead, which shows the write at
 * once and sends it as JSON.
 */

/** Where the forms post when the script is not running. */
export const formPath = "/api/todos/form"

const hidden = (name: string, value: string | Accessor<string>) =>
  h.input({ type: "hidden", name, value })

/**
 * A form that posts to `formPath`. `h.form` takes neither `method` nor
 * `action` (and `h.button` neither `name` nor `value`), so these go through
 * `element`, which takes any props and children, unchecked.
 */
const form = (
  props: {
    readonly back: Accessor<string>
    readonly class?: string
    readonly onSubmit?: (event: SubmitEvent) => void
  },
  ...children: ReadonlyArray<Child>
) => {
  const { back, ...rest } = props
  // `back`: the page to come back to (Referer is not always sent).
  return element("form", { method: "post", action: formPath, ...rest }, [
    hidden("back", back),
    ...children,
  ])
}

/** A submit button that posts the write `tag` without the script, and sends `write` with it. */
const submit = (
  send: Senders<TodosEvent>,
  tag: Write["_tag"],
  write: () => Write,
  props: Readonly<Record<string, unknown>>,
  children?: Child,
) =>
  element(
    "button",
    { ...props, name: "_tag", value: tag, onClick: sending(send, write) },
    children,
  )

/** Sends `write` instead of posting the form the button is in. */
const sending =
  (send: Senders<TodosEvent>, write: () => Write) => (event: MouseEvent) => {
    event.preventDefault()
    send.Write({ write: write() })
  }

const TodoItem = component(
  (props: {
    readonly todo: Projected<Todo>
    readonly editing: Accessor<boolean>
    readonly pending: Accessor<boolean>
    readonly send: Senders<TodosEvent>
    readonly back: Accessor<string>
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
      form(
        { class: "view", back: props.back },
        hidden("id", id),
        hidden("completed", () => String(!todo.completed)),
        submit(
          send,
          "Toggle",
          () => ({ _tag: "Toggle", id, completed: !todo.completed }),
          {
            class: "toggle",
            "aria-label": () =>
              `Mark ${todo.title} as ${todo.completed ? "active" : "complete"}`,
            "aria-pressed": () => String(todo.completed),
          },
          () => (todo.completed ? "✔" : "○"),
        ),
        h.label({ onDblClick: () => send.Edit({ id }) }, () => todo.title),
        submit(send, "Remove", () => ({ _tag: "Remove", id }), {
          class: "destroy",
          "aria-label": () => `Delete ${todo.title}`,
        }),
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
  const router = yield* Router
  const back = () => router.location().href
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
      form(
        {
          back,
          onSubmit: (event) => {
            event.preventDefault()
            const input = (
              event.currentTarget as HTMLFormElement
            ).elements.namedItem("title") as HTMLInputElement
            send.Write({
              write: {
                _tag: "Add",
                id: SecureRandom.uuidV4Unsafe(),
                title: input.value,
              },
            })
            input.value = ""
          },
        },
        hidden("_tag", "Add"),
        h.input({
          class: "new-todo",
          name: "title",
          "aria-label": "New todo",
          placeholder: "What needs to be done?",
          autofocus: true,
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
        children: form(
          { back },
          hidden("completed", () => String(left() > 0)),
          submit(
            send,
            "ToggleAll",
            () => ({ _tag: "ToggleAll", completed: untrack(left) > 0 }),
            {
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
              back,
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
          children: form(
            { back },
            submit(
              send,
              "ClearCompleted",
              () => ({ _tag: "ClearCompleted" }),
              { class: "clear-completed" },
              "Clear completed",
            ),
          ),
        }),
      ),
    }),
  )
})
