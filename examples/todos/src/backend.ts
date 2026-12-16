import { Effect, Layer, Ref } from "effect"
import { ServerFn } from "sigil/fn"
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

/** The server functions' handlers, on a list kept in the server's memory (a database in a real app). */
const handlers = (saved: Ref.Ref<typeof Todos.Type>) =>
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
  ] as const

/** The list, empty when the Layer is built. */
const withList = <A, E, R>(
  layer: (saved: Ref.Ref<typeof Todos.Type>) => Layer.Layer<A, E, R>,
) =>
  Layer.unwrap(Effect.map(Ref.make<typeof Todos.Type>([]), layer)).pipe(
    Layer.provideMerge(Live.layer()),
  )

/** The handlers served (and given to each request), with the `Reactivity` (`Live`) they need. */
export const backend = withList((saved) =>
  serverFns(handlers(saved), { root: rootRoute, pages }),
)

/** The handlers run in place, outside a request: the browser's tests. */
export const inPlace = withList((saved) =>
  ServerFn.layerInPlace(handlers(saved)),
)
