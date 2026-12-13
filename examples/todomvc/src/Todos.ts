import { Context, Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { origin, originHeader } from "sigil/live"
import { RouterState } from "sigil/router"
import { Todos, Write } from "./Todo.ts"

/**
 * The two doors to the server, as services: what the route's loader reads
 * (`TodoList`) and where the page's machine sends its writes (`TodoWrites`).
 * In the browser both go over HTTP; on the server the loader reads the store
 * (see `server.ts`), and a server render never sends a write.
 */

export class TodosUnavailable extends Schema.TaggedError<TodosUnavailable>()(
  "TodosUnavailable",
  { reason: Schema.String },
) {}

export class WriteRefused extends Schema.TaggedError<WriteRefused>()(
  "WriteRefused",
  { reason: Schema.String },
) {}

/** Where the browser's requests go: `/api/todos` on the page's own origin. */
export const apiPath = "/api/todos"

/** What the browser posts: the write, and the page it shows, for the single-flight answer. */
export const WriteRequest = Schema.Struct({ write: Write, href: Schema.String })

/**
 * What the server answers: its list after the write, and the new data of the
 * loaders the write changed at `href` (a single flight), for `router.apply`.
 */
export const WriteAnswer = Schema.Struct({ todos: Todos, state: RouterState })
export type WriteAnswer = typeof WriteAnswer.Type

export class TodoList extends Context.Service<
  TodoList,
  { readonly list: Effect.Effect<Todos, TodosUnavailable> }
>()("todomvc/TodoList") {
  /** The browser's: `GET /api/todos`. */
  static readonly layerHttp = Layer.effect(
    TodoList,
    Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.filterStatusOk,
      )
      return TodoList.of({
        list: client.get(apiPath).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Todos)),
          Effect.mapError(
            (error) => new TodosUnavailable({ reason: error.message }),
          ),
        ),
      })
    }),
  )
}

export class TodoWrites extends Context.Service<
  TodoWrites,
  {
    /** Sends one write from the page at `href`. */
    readonly send: (
      write: Write,
      href: string,
    ) => Effect.Effect<WriteAnswer, WriteRefused>
  }
>()("todomvc/TodoWrites") {
  /** The browser's: `POST /api/todos` with JSON; the live echo of this page's own write is skipped. */
  static readonly layerHttp = Layer.effect(
    TodoWrites,
    Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.filterStatusOk,
      )
      const encode = Schema.encodeEffect(WriteRequest)
      return TodoWrites.of({
        send: (write, href) =>
          encode({ write, href }).pipe(
            Effect.flatMap((body) =>
              HttpClientRequest.post(apiPath).pipe(
                HttpClientRequest.setHeader(originHeader, origin),
                HttpClientRequest.bodyJson(body),
              ),
            ),
            Effect.flatMap(client.execute),
            Effect.flatMap(HttpClientResponse.schemaBodyJson(WriteAnswer)),
            Effect.mapError(
              (error) => new WriteRefused({ reason: error.message }),
            ),
          ),
      })
    }),
  )
}
