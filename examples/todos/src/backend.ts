import { Effect, Layer, Ref } from "effect"
import { Live, serverFns } from "sigil/server"
import {
  addTodo,
  loadTodos,
  removeTodo,
  saveTodos,
  Todo,
  type Todos,
  toggleAll,
  toggleTodo,
} from "./api.ts"
import { pages, rootRoute } from "./pages.ts"

/**
 * The server functions' handlers, on a list kept in the server's memory (a
 * database in a real app), and the `Reactivity` (`Live`) they need.
 */
export const backend = Layer.unwrap(
  Effect.gen(function* () {
    const saved = yield* Ref.make<typeof Todos.Type>([])
    return serverFns(
      [
        loadTodos.implement(() => Ref.get(saved)),
        saveTodos.implement(({ todos }) => Ref.set(saved, todos)),
        addTodo.implement(({ title }) =>
          Ref.update(saved, (todos) =>
            title.trim() === ""
              ? todos
              : [
                  ...todos,
                  new Todo({
                    id: Math.max(0, ...todos.map((todo) => todo.id)) + 1,
                    title: title.trim(),
                    done: false,
                  }),
                ],
          ),
        ),
        toggleTodo.implement(({ id }) =>
          Ref.update(saved, (todos) =>
            todos.map((todo) =>
              todo.id === id ? new Todo({ ...todo, done: !todo.done }) : todo,
            ),
          ),
        ),
        removeTodo.implement(({ id }) =>
          Ref.update(saved, (todos) => todos.filter((todo) => todo.id !== id)),
        ),
        toggleAll.implement(({ done }) =>
          Ref.update(saved, (todos) =>
            todos.map((todo) => new Todo({ ...todo, done })),
          ),
        ),
      ],
      { root: rootRoute, pages },
    )
  }),
).pipe(Layer.provideMerge(Live.layer()))
