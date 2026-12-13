import { Context, Effect, Layer, Option, Semaphore } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Reactivity } from "effect/reactivity"
import { applyWrite, key, normalize, Todos, type Write } from "../Todo.ts"
import {
  TodoList,
  TodoWrites,
  TodosUnavailable,
  WriteRefused,
} from "../Todos.ts"

/**
 * The server's list, in a `KeyValueStore` (files under `.data/` in dev, memory
 * in tests). One write at a time; each invalidates `key("todos")` through the
 * `Reactivity` the live channel publishes, so every other page reloads.
 */
export class Store extends Context.Service<
  Store,
  {
    readonly list: Effect.Effect<Todos, TodosUnavailable>
    readonly apply: (write: Write) => Effect.Effect<Todos, WriteRefused>
  }
>()("todomvc/Store") {
  static readonly layer = Layer.effect(
    Store,
    Effect.gen(function* () {
      const kv = KeyValueStore.toSchemaStore(
        yield* KeyValueStore.KeyValueStore,
        Todos,
      )
      const reactivity = yield* Reactivity.Reactivity
      const lock = yield* Semaphore.make(1)
      const list = kv.get("todos").pipe(
        Effect.map(Option.getOrElse((): Todos => [])),
        Effect.mapError(
          (error) => new TodosUnavailable({ reason: error.message }),
        ),
      )
      const apply = Effect.fnUntraced(
        function* (write: Write) {
          const before = yield* list
          const valid = normalize(write)
          if (valid === undefined) return before
          const after = applyWrite(before, valid)
          yield* kv.set("todos", after)
          return after
        },
        Effect.mapError((error) => new WriteRefused({ reason: error.message })),
        lock.withPermits(1),
        (write) => reactivity.mutation([key("todos")], write),
      )
      return Store.of({ list, apply })
    }),
  )
}

/** The route's loader on the server reads the store directly. */
export const listLayer = Layer.effect(
  TodoList,
  Store.use((store) => Effect.succeed(TodoList.of({ list: store.list }))),
)

/** A server render builds the page, whose machine needs `TodoWrites`, but never sends a write. */
export const writesLayer = Layer.succeed(
  TodoWrites,
  TodoWrites.of({
    send: () => Effect.die("a server render does not send writes"),
  }),
)
