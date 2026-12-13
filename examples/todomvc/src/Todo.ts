import { Schema } from "effect"
import { Route } from "sigil/router"

/**
 * The data both sides share: a todo, the writes that change the list, and
 * `applyWrite`, the one function that applies a write. The server applies it
 * to what it stores; the browser applies the writes still on their way to
 * what the server last sent, so the page shows them at once.
 */

export const Todo = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  completed: Schema.Boolean,
})
export type Todo = typeof Todo.Type

export const Todos = Schema.Array(Todo)
export type Todos = typeof Todos.Type

/**
 * A change to the list. Every write says the state it wants (`completed`, the
 * new `title`), not "flip it", so applying it twice is applying it once: the
 * browser can show a write on top of a list that already has it.
 */
export const Add = Schema.TaggedStruct("Add", {
  id: Schema.String,
  title: Schema.String,
})
export const Toggle = Schema.TaggedStruct("Toggle", {
  id: Schema.String,
  completed: Schema.Boolean,
})
export const Rename = Schema.TaggedStruct("Rename", {
  id: Schema.String,
  title: Schema.String,
})
export const Remove = Schema.TaggedStruct("Remove", { id: Schema.String })
export const ToggleAll = Schema.TaggedStruct("ToggleAll", {
  completed: Schema.Boolean,
})
export const ClearCompleted = Schema.TaggedStruct("ClearCompleted", {})

export const Write = Schema.Union([
  Add,
  Toggle,
  Rename,
  Remove,
  ToggleAll,
  ClearCompleted,
])
export type Write = typeof Write.Type

const update = (
  todos: Todos,
  id: string,
  change: Partial<Omit<Todo, "id">>,
): Todos =>
  todos.map((todo) => (todo.id === id ? { ...todo, ...change } : todo))

/** The list after `write`. Pure, and idempotent: `apply(apply(l, w), w)` is `apply(l, w)`. */
export const applyWrite = (todos: Todos, write: Write): Todos => {
  switch (write._tag) {
    case "Add":
      return todos.some((todo) => todo.id === write.id)
        ? todos
        : [...todos, { id: write.id, title: write.title, completed: false }]
    case "Toggle":
      return update(todos, write.id, { completed: write.completed })
    case "Rename":
      return update(todos, write.id, { title: write.title })
    case "Remove":
      return todos.filter((todo) => todo.id !== write.id)
    case "ToggleAll":
      return todos.map((todo) => ({ ...todo, completed: write.completed }))
    case "ClearCompleted":
      return todos.filter((todo) => !todo.completed)
  }
}

/**
 * The write the user meant, or nothing: a title is trimmed, an empty new
 * title adds nothing, and renaming to an empty title removes the todo (the
 * TodoMVC rules). The
 * page and the server both apply it.
 */
export const normalize = (write: Write): Write | undefined => {
  switch (write._tag) {
    case "Add": {
      const title = write.title.trim()
      return title === "" ? undefined : { ...write, title }
    }
    case "Rename": {
      const title = write.title.trim()
      return title === ""
        ? { _tag: "Remove", id: write.id }
        : { ...write, title }
    }
    default:
      return write
  }
}

/** The app's reactivity key: the server invalidates it on every write. */
export const key = Route.keys<{ readonly todos: void }>()

/** The filters, in the URL as `?show=`. */
export const Filter = Schema.Literals(["all", "active", "completed"])
export type Filter = typeof Filter.Type

export const passes = (filter: Filter, todo: { readonly completed: boolean }) =>
  filter === "all" ||
  (filter === "completed" ? todo.completed : !todo.completed)
