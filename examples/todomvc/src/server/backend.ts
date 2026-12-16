import { Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import type { KeyValueStore } from "effect/persistence"
import { Live, serverFns } from "sigil/server"
import {
  addTodo,
  clearCompleted,
  listTodos,
  removeTodo,
  renameTodo,
  toggleAll,
  toggleTodo,
} from "../api.ts"
import { app } from "../pages.ts"
import { Store } from "./Store.ts"

const apply = Store.use((store) => Effect.succeed(store.apply))

/** The server functions' handlers, on the `Store`. */
export const handlers = [
  listTodos.implement(() => Store.use((store) => store.list)),
  addTodo.implement(({ id, title }) =>
    Effect.flatMap(apply, (apply) =>
      apply({ _tag: "Add", id: id ?? SecureRandom.uuidV4Unsafe(), title }),
    ),
  ),
  toggleTodo.implement(({ id, completed }) =>
    Effect.flatMap(apply, (apply) => apply({ _tag: "Toggle", id, completed })),
  ),
  renameTodo.implement(({ id, title }) =>
    Effect.flatMap(apply, (apply) => apply({ _tag: "Rename", id, title })),
  ),
  removeTodo.implement(({ id }) =>
    Effect.flatMap(apply, (apply) => apply({ _tag: "Remove", id })),
  ),
  toggleAll.implement(({ completed }) =>
    Effect.flatMap(apply, (apply) => apply({ _tag: "ToggleAll", completed })),
  ),
  clearCompleted.implement(() =>
    Effect.flatMap(apply, (apply) => apply({ _tag: "ClearCompleted" })),
  ),
] as const

/** The handlers' routes, and each request's `ServerFns`. */
export const functions = serverFns(handlers, app)

/**
 * The handlers on the store, with the live channel's `Reactivity`, so each
 * write reaches the other pages. `store` is where the list is kept: files
 * when served, memory in tests.
 */
export const backend = (store: Layer.Layer<KeyValueStore.KeyValueStore>) =>
  functions.pipe(
    Layer.provideMerge(Store.layer),
    Layer.provideMerge(Live.layer()),
    Layer.provide(store),
  )
