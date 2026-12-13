import { Context, Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import type { KeyValueStore } from "effect/persistence"
import { Live, renderPage, singleFlight, stateScript } from "sigil/server"
import { app } from "../pages.ts"
import { Write } from "../Todo.ts"
import { apiPath, WriteAnswer, WriteRequest } from "../Todos.ts"
import { formPath } from "../TodoPage.ts"
import { listLayer, Store, writesLayer } from "./Store.ts"

/**
 * The server, as one `HttpRouter`: the page (server-rendered, with the data
 * the browser starts from), the JSON API the page's machine writes through,
 * the form endpoint that makes the page work without its script, and the
 * live channel that tells other pages about writes.
 *
 * SolidStart turns `"use server"` functions into endpoints at build time;
 * here each endpoint is a route with Schemas on both sides.
 */

/** The `index.html` Vite transformed for this request, with `<!--app-html-->` and `<!--app-state-->` in it. */
export class Template extends Context.Service<Template, string>()(
  "todomvc/Template",
) {}

const fill = (
  template: string,
  page: { html: string; state: string; title: string | undefined },
) =>
  template
    .replace("<!--app-html-->", page.html)
    .replace("<!--app-state-->", page.state)
    .replace(
      /<title>.*<\/title>/,
      `<title>${(page.title ?? "TodoMVC").replace(/</g, "&lt;")}</title>`,
    )

/** `GET /*`: the page at the request's URL. */
const page = HttpRouter.add(
  "GET",
  "/*",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const rendered = yield* renderPage(request.url, app)
    if (rendered.location !== undefined)
      return HttpServerResponse.redirect(rendered.location)
    return HttpServerResponse.text(
      fill(yield* Template, {
        html: rendered.html,
        state: stateScript(rendered.state),
        title: rendered.title,
      }),
      { status: rendered.status, contentType: "text/html; charset=utf-8" },
    )
  }),
)

/** `GET /api/todos`: the list, for the browser's loader. */
const list = HttpRouter.add(
  "GET",
  apiPath,
  Store.use((store) => store.list).pipe(
    Effect.flatMap((todos) => HttpServerResponse.json(todos)),
  ),
)

const encodeAnswer = Schema.encodeEffect(WriteAnswer)

/**
 * `POST /api/todos`: one write, as JSON. The answer carries the list after it
 * and, in one flight, the new data of the loaders it changed at the page the
 * browser shows; the live echo to that page is skipped (`withOrigin`).
 */
const write = HttpRouter.add(
  "POST",
  apiPath,
  Live.withOrigin(
    Effect.gen(function* () {
      const { write, href } =
        yield* HttpServerRequest.schemaBodyJson(WriteRequest)
      const { value, state } = yield* singleFlight(
        Store.use((store) => store.apply(write)),
        { ...app, href },
      )
      return yield* HttpServerResponse.json(
        yield* encodeAnswer({ todos: value, state }),
      )
    }),
  ).pipe(
    Effect.catchTag("WriteRefused", (error) =>
      Effect.succeed(HttpServerResponse.text(error.reason, { status: 409 })),
    ),
  ),
)

/** A form's fields: the write's, as strings. */
const FormFields = Schema.Struct({
  _tag: Schema.String,
  id: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  completed: Schema.optional(Schema.Literals(["true", "false"])),
  back: Schema.optional(Schema.String),
})

/** Only a path on this site: a form cannot send the browser elsewhere. */
const local = (back: string | undefined) =>
  back !== undefined && back.startsWith("/") && !back.startsWith("//")
    ? back
    : "/"
const decodeWrite = Schema.decodeUnknownEffect(Write)

/**
 * `POST /api/todos/form`: the same writes, from a form posted without the
 * script (SolidStart's `<form action={addTodo}>`). It answers with the page
 * the form was on, so the browser shows the new list.
 */
const form = HttpRouter.add(
  "POST",
  formPath,
  Effect.gen(function* () {
    const { back, ...fields } =
      yield* HttpServerRequest.schemaBodyUrlParams(FormFields)
    const write = yield* decodeWrite({
      ...fields,
      ...(fields._tag === "Add" ? { id: SecureRandom.uuidV4Unsafe() } : {}),
      ...(fields.completed === undefined
        ? {}
        : { completed: fields.completed === "true" }),
    })
    yield* Store.use((store) => store.apply(write))
    return HttpServerResponse.redirect(local(back), { status: 303 })
  }),
)

/**
 * Everything the server runs, given where the list is stored: files in dev,
 * memory in tests. `Live.layer` is the `Reactivity` the store invalidates
 * through, so each write reaches the other pages.
 */
export const routes = (store: Layer.Layer<KeyValueStore.KeyValueStore>) =>
  Layer.mergeAll(page, list, write, form, Live.route("/live")).pipe(
    Layer.provideMerge(Layer.mergeAll(listLayer, writesLayer)),
    Layer.provideMerge(Store.layer),
    Layer.provideMerge(Live.layer()),
    Layer.provide(store),
  )

/**
 * A fetch-style handler; each call is given the transformed template:
 * `handler(request, Context.make(Template, html))`.
 */
export const makeHandler = (store: Layer.Layer<KeyValueStore.KeyValueStore>) =>
  HttpRouter.toWebHandler(routes(store), { disableLogger: true })
