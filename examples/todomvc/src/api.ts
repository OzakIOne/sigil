import { Schema, SchemaTransformation } from "effect"
import { ServerFn } from "sigil/fn"
import { Todos, type Write } from "./Todo.ts"

/**
 * SolidStart's `query` and six `action`s, as server functions: each defined
 * once by its Schemas, run on the server (`server/backend.ts`), called from
 * the page's machine, and posted by a form when the script is not running.
 */

export class TodosUnavailable extends Schema.TaggedError<TodosUnavailable>()(
  "TodosUnavailable",
  { reason: Schema.String },
) {}

export class WriteRefused extends Schema.TaggedError<WriteRefused>()(
  "WriteRefused",
  { reason: Schema.String },
) {}

/** A form field holding `"true"` or `"false"`: a boolean, in a form and over the wire. */
const BooleanField = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(
    Schema.Boolean,
    SchemaTransformation.transform({
      decode: (text) => text === "true",
      encode: (bool) => (bool ? "true" : "false"),
    }),
  ),
)

export const listTodos = ServerFn.make("listTodos", {
  payload: {},
  success: Todos,
  error: TodosUnavailable,
})

const write = { success: Todos, error: WriteRefused } as const

/** A form gives no id: the server makes one. The page's machine gives one, to show the todo at once. */
export const addTodo = ServerFn.make("addTodo", {
  payload: { title: Schema.String, id: Schema.optional(Schema.String) },
  ...write,
})
export const toggleTodo = ServerFn.make("toggleTodo", {
  payload: { id: Schema.String, completed: BooleanField },
  ...write,
})
export const renameTodo = ServerFn.make("renameTodo", {
  payload: { id: Schema.String, title: Schema.String },
  ...write,
})
export const removeTodo = ServerFn.make("removeTodo", {
  payload: { id: Schema.String },
  ...write,
})
export const toggleAll = ServerFn.make("toggleAll", {
  payload: { completed: BooleanField },
  ...write,
})
export const clearCompleted = ServerFn.make("clearCompleted", {
  payload: {},
  ...write,
})

/** Sends one write of the page's machine to its server function. */
export const send = (write: Write) => {
  switch (write._tag) {
    case "Add":
      return addTodo({ id: write.id, title: write.title })
    case "Toggle":
      return toggleTodo({ id: write.id, completed: write.completed })
    case "Rename":
      return renameTodo({ id: write.id, title: write.title })
    case "Remove":
      return removeTodo({ id: write.id })
    case "ToggleAll":
      return toggleAll({ completed: write.completed })
    case "ClearCompleted":
      return clearCompleted({})
  }
}
