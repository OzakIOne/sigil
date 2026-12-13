import { it } from "@effect/vitest"
import { Context, Effect, Layer, Ref, Schema } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { h, start } from "sigil/dom"
import { For } from "sigil/render"
import { ServerFn, ServerFnError } from "sigil/fn"
import { useMachine, valueMachine } from "sigil/machine"
import { History, Route, Router } from "sigil/router"
import { Live, renderDocument, serverFns } from "sigil/server"
import { label, role, Scene } from "sigil/test"

// api.ts: imported by the server and the browser.
const Note = Schema.Struct({ id: Schema.Number, title: Schema.String })

class TitleTaken extends Schema.TaggedError<TitleTaken>()("TitleTaken", {
  title: Schema.String,
}) {}

const listNotes = ServerFn.make("listNotes", {
  payload: {},
  success: Schema.Array(Note),
})

const addNote = ServerFn.make("addNote", {
  payload: { title: Schema.NonEmptyString },
  success: Note,
  error: TitleTaken,
})

// routes.ts: the loader calls a server function; `schema` puts its data in the page.
const key = Route.keys<{ readonly notes: void }>()

const rootRoute = Route.root()
const notesRoute = Route.make(rootRoute, {
  path: "notes",
  loader: () => listNotes({}),
  schema: Schema.Array(Note),
  reactivityKeys: () => [key("notes")],
})

// The page: a form that posts without JavaScript, and runs the machine's task with it.
const adder = valueMachine({
  name: "add-note",
  task: {
    input: addNote.payload,
    success: Note,
    error: Schema.Union([TitleTaken, ServerFnError]),
    run: ({ input }) => addNote(input),
  },
})

const pages = [
  Route.page(notesRoute, (notes) =>
    Effect.gen(function* () {
      const add = yield* useMachine(adder)
      return h.section(
        h.ul(For({ each: notes.data, children: (note) => h.li(note.title) })),
        h.form(
          { ...addNote.form((input) => add.run(input)) },
          h.input({ name: "title", "aria-label": "Title" }),
          h.button({ type: "submit" }, "Add"),
        ),
      )
    }),
  ),
]

// server.ts: the handlers, then the server entry's routes.
class Db extends Context.Service<
  Db,
  Ref.Ref<ReadonlyArray<typeof Note.Type>>
>()("guide/server/Db") {
  static readonly layer = Layer.effect(
    Db,
    Ref.make<ReadonlyArray<typeof Note.Type>>([{ id: 1, title: "one" }]),
  )
}

const backend = serverFns(
  [
    listNotes.implement(() => Db.use(Ref.get)),
    addNote.implement(({ title }) =>
      Effect.gen(function* () {
        const db = yield* Db
        const notes = yield* Ref.get(db)
        if (notes.some((note) => note.title === title))
          return yield* new TitleTaken({ title })
        const note = { id: notes.length + 1, title }
        const reactivity = yield* Reactivity.Reactivity
        yield* reactivity.mutation(
          [key("notes")],
          Ref.set(db, [...notes, note]),
        )
        return note
      }),
    ),
  ],
  { root: rootRoute, pages },
).pipe(Layer.provideMerge(Db.layer), Layer.provideMerge(Live.layer()))

const server = (template: string) =>
  HttpRouter.add("GET", "/*", (request) =>
    renderDocument(request.url, { root: rootRoute, pages, template }),
  ).pipe(Layer.provideMerge(backend))

// main.ts: the browser.
export const browser = (container: HTMLElement) =>
  Layer.effectDiscard(start(container)).pipe(
    Layer.provide(Router.layer({ root: rootRoute, pages })),
    Layer.provide([History.layerBrowser, ServerFn.layerClient]),
    Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
  )

const template = `<html><head><title>notes</title></head><body><div id="app"><!--app--></div></body></html>`

/** The server as a web handler, and a fetch that reaches it. */
const serve = () => {
  const web = HttpRouter.toWebHandler(server(template), { disableLogger: true })
  const fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    web.handler(new Request(new URL(String(input), "http://notes.test"), init))
  return { ...web, fetch }
}

it.effect(
  "the server renders the page with its data; the form posts to the call without JavaScript",
  () =>
    Effect.gen(function* () {
      const { fetch, dispose } = serve()
      yield* Effect.addFinalizer(() => Effect.promise(dispose))
      const page = yield* Effect.promise(() =>
        fetch("/notes").then((r) => r.text()),
      )
      expect(page).toContain("<li>one</li>")
      expect(page).toContain('<form method="post" action="/_sigil/fn/addNote">')
      expect(page).toContain(
        '<script type="application/json" id="sigil-state">',
      )
      const posted = yield* Effect.promise(() =>
        fetch("/_sigil/fn/addNote", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: "title=two",
        }),
      )
      expect(posted.status).toBe(303)
      const after = yield* Effect.promise(() =>
        fetch("/notes").then((r) => r.text()),
      )
      expect(after).toContain("<li>two</li>")
    }).pipe(Effect.scoped),
)

it.effect(
  "the browser starts on the server's page, and a submit is the machine's call",
  () =>
    Effect.gen(function* () {
      const { fetch, dispose } = serve()
      yield* Effect.addFinalizer(() => Effect.promise(dispose))
      const html = yield* Effect.promise(() =>
        fetch("/notes").then((r) => r.text()),
      )
      document.body.innerHTML = html.slice(
        html.indexOf("<body>") + 6,
        html.indexOf("</body>"),
      )
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          document.body.innerHTML = ""
        }),
      )
      const container = document.getElementById("app")!
      const item = container.querySelector("li")
      const scene = yield* Scene.make(Layer.effectDiscard(start(container)), {
        url: "/notes",
        layers: [
          ServerFn.layerClient.pipe(
            Layer.provide(FetchHttpClient.layer),
            Layer.provide(
              Layer.succeed(
                FetchHttpClient.Fetch,
                fetch as typeof globalThis.fetch,
              ),
            ),
          ),
          Router.layer({ root: rootRoute, pages }),
        ],
      })
      // The server's nodes, adopted.
      expect(container.querySelector("li")).toBe(item)
      yield* scene.type(label("Title"), "two")
      yield* scene.click(role("button", { name: "Add" }))
      yield* scene.expect(role("listitem")).toHaveTexts(["one", "two"])
    }).pipe(Effect.scoped),
)
