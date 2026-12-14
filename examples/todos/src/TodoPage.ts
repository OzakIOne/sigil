import { css } from "@sigil/design"
import { h } from "sigil/dom"
import { component, For, Show } from "sigil/render"
import { Effect } from "effect"
import { type Projected, type Senders, useMachine } from "sigil/machine"
import { Link, type Route } from "sigil/router"
import { type Accessor, computed, selector } from "sigil/signal"
import { type Filter, todosRoute } from "./routes.ts"
import { addTodo, removeTodo, type Todo, toggleAll, toggleTodo } from "./api.ts"
import { type TodosEvent, todosMachine } from "./Todos.ts"

/**
 * TodoMVC with the builder: no JSX, no compiler. Lists only take `li` (the
 * builder checks it), every binding updates one node, and the filter is a
 * typed search param. The list is a machine's state, read through a
 * projection: toggling one todo rewrites that row's toggle and label. Each
 * row is one form whose toggle and delete buttons post it to their own server
 * function, so the page works without JavaScript.
 */

const field = {
  width: "full",
  boxSizing: "border-box",
  paddingBlock: "md",
  paddingInline: "lg",
  fontSize: "lead",
  borderWidth: "none",
  borderBottomWidth: "hairline",
  borderBottomStyle: "solid",
  borderBottomColor: "line",
  backgroundColor: "panel",
  color: "text",
} as const

const plainButton = {
  borderWidth: "none",
  background: "transparent",
  color: "muted",
  cursor: "pointer",
} as const

const styles = {
  app: css.class({
    maxWidth: "narrow",
    marginInline: "auto",
    marginBlock: "2xl",
    backgroundColor: "panel",
    boxShadow: "raised",
  }),
  title: css.class({
    textAlign: "center",
    fontSize: "display",
    fontWeight: "thin",
    color: "brand",
    margin: 0,
    paddingTop: "lg",
  }),
  newTodo: `new-todo ${css.class(field, { paddingInline: "2xl" })}`,
  edit: `edit ${css.class(field)}`,
  main: css.class({ position: "relative" }),
  toggleAll: css.class(plainButton, {
    position: "absolute",
    left: "edge",
    $raw: { top: "-36px" },
  }),
  list: `todo-list ${css.class({ listStyle: "none", margin: 0, padding: 0 })}`,
  item: css.class({
    borderBottomWidth: "hairline",
    borderBottomStyle: "solid",
    borderBottomColor: "line",
  }),
  view: css.class({
    display: "flex",
    alignItems: "center",
    gap: "md",
    paddingBlock: "md",
    paddingInline: "lg",
  }),
  label: css.class({ flex: "fill" }),
  doneLabel: css.class({
    flex: "fill",
    textDecoration: "line-through",
    color: "muted",
  }),
  toggle: css.class(plainButton, { fontSize: "lead", color: "brand" }),
  destroy: css.class(plainButton, {
    fontSize: "title",
    color: "brand",
    _hover: { color: "text" },
  }),
  footer: css.class({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBlock: "sm",
    paddingInline: "lg",
    fontSize: "small",
    color: "muted",
  }),
  filters: css.class({
    display: "flex",
    gap: "xs",
    listStyle: "none",
    margin: 0,
    padding: 0,
  }),
  filter: css.class({
    color: "muted",
    textDecoration: "none",
    paddingBlock: "xs",
    paddingInline: "sm",
    borderWidth: "hairline",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: "sm",
    _hover: { borderColor: "line" },
    "&[aria-current=page]": { borderColor: "brand", color: "text" },
  }),
  clear: css.class(plainButton, { _hover: { color: "text" } }),
}

const visible = (filter: Filter, todo: Projected<Todo>) =>
  filter === "all" || (filter === "done" ? todo.done : !todo.done)

const TodoItem = component(
  (props: {
    readonly todo: Projected<Todo>
    readonly editing: Accessor<boolean>
    readonly send: Senders<TodosEvent>
  }) => {
    const { todo, send } = props
    const { id } = todo
    return h.li(
      { class: styles.item },
      Show({
        when: props.editing,
        // One form, two functions: each button posts it to its own (`formaction`).
        fallback: h.form(
          { class: styles.view },
          h.input({ type: "hidden", name: "id", value: String(id) }),
          h.button(
            {
              ...toggleTodo.button(send.Toggle),
              class: styles.toggle,
              "aria-label": () =>
                `Mark ${todo.title} as ${todo.done ? "not done" : "done"}`,
              "aria-pressed": () => String(todo.done),
            },
            () => (todo.done ? "✔" : "○"),
          ),
          h.label(
            {
              class: () => (todo.done ? styles.doneLabel : styles.label),
              onDblClick: () => send.Edit({ id }),
            },
            () => todo.title,
          ),
          h.button(
            {
              ...removeTodo.button(send.Remove),
              class: styles.destroy,
              "aria-label": () => `Delete ${todo.title}`,
            },
            "×",
          ),
        ),
        children: h.input({
          class: styles.edit,
          value: () => todo.title,
          ref: (input) => queueMicrotask(() => input.focus()),
          onKeyDown: (event) => {
            if (event.key === "Escape") send.CancelEdit()
            if (event.key === "Enter") event.currentTarget.blur()
          },
          onBlur: (event) => {
            if (!props.editing()) return
            send.Rename({ id, title: event.currentTarget.value })
          },
        }),
      }),
    )
  },
)

const FilterLink = (filter: Filter, label: string) =>
  h.li(
    Link({
      to: todosRoute,
      search: { filter },
      class: styles.filter,
      children: label,
    }),
  )

export const TodoPage = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof todosRoute>,
) {
  const list = yield* useMachine(todosMachine, {
    input: match.data(),
  })
  const { send } = list
  const todos = list.project((s) => s.todos)
  const editing = selector(list.select((s) => s.editing))
  const shown = computed(() =>
    todos().filter((todo) => visible(match.search().filter, todo)),
  )
  const left = list.select((s) => s.todos.filter((todo) => !todo.done).length)
  let field: HTMLInputElement | undefined
  return h.section(
    { class: styles.app },
    h.header(
      h.h1({ class: styles.title }, "todos"),
      // Without JavaScript Enter posts the form to `addTodo`; with it, the machine gets `Add`.
      h.form(
        {
          ...addTodo.form((input) => {
            send.Add(input)
            if (field !== undefined) field.value = ""
          }),
        },
        h.input({
          class: styles.newTodo,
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
      when: list.select((s) => s.todos.length > 0),
      children: [
        h.section(
          { class: styles.main },
          h.form(
            { ...toggleAll.form(send.ToggleAll) },
            h.input({
              type: "hidden",
              name: "done",
              value: () => String(left() > 0),
            }),
            h.button(
              {
                type: "submit",
                class: styles.toggleAll,
                "aria-label": "Mark all as done",
                "aria-pressed": () => String(left() === 0),
              },
              "❯",
            ),
          ),
          h.ul(
            { class: styles.list },
            For({
              each: shown,
              key: (todo) => todo.id,
              children: (todo) =>
                TodoItem({ todo, editing: () => editing(todo.id), send }),
            }),
          ),
        ),
        h.footer(
          { class: styles.footer },
          h.span({ class: "todo-count" }, h.strong(left), () =>
            left() === 1 ? " item left" : " items left",
          ),
          h.ul(
            { class: styles.filters },
            FilterLink("all", "All"),
            FilterLink("active", "Active"),
            FilterLink("done", "Done"),
          ),
          Show({
            when: list.select((s) => s.todos.some((todo) => todo.done)),
            children: h.button(
              {
                class: styles.clear,
                onClick: () => send.ClearDone(),
              },
              "Clear completed",
            ),
          }),
        ),
      ],
    }),
  )
})
