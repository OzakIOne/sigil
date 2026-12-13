import { Schema } from "effect"
import { ServerFn } from "sigil/fn"

/** The calls the browser makes to the server; their handlers are in `backend.ts`. */

export class Todo extends Schema.Class<Todo>("Todo")({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Boolean,
}) {}

export const Todos = Schema.Array(Todo)

/** The saved list. */
export const loadTodos = ServerFn.make("loadTodos", {
  payload: {},
  success: Todos,
})

/** Saves the list as the page's machine has it. */
export const saveTodos = ServerFn.make("saveTodos", {
  payload: { todos: Todos },
})

/** Adds one: what the new-todo form posts without JavaScript. */
export const addTodo = ServerFn.make("addTodo", {
  payload: { title: Schema.String },
})
