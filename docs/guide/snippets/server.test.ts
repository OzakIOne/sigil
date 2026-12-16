import { it } from "@effect/vitest"
import { Context, Effect, Layer, Ref, Schema } from "effect"
import { FetchHttpClient, HttpRouter, HttpServerRequest } from "effect/http"
import { AsyncResult, Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { h, start } from "sigil/dom"
import { component, For } from "sigil/render"
import { ServerFn, ServerFnError } from "sigil/fn"
import { useMachine, valueMachine } from "sigil/machine"
import { History, Route, Router } from "sigil/router"
import { Live, renderDocument, serverFns } from "sigil/server"
import { label, role, Scene } from "sigil/test"
import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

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
  // The page's head: the server writes it in the template, the browser keeps it in sync.
  meta: ({ data }) => ({
    title: "Notes",
    description: `${data?.length ?? 0} notes`,
    canonical: "https://notes.test/notes",
    alternates: [{ hreflang: "fr", href: "https://notes.test/fr/notes" }],
    jsonLd: [{ "@type": "CollectionPage", name: "Notes" }],
  }),
})

// A slow part: the page goes out without waiting for it, and it follows in the same response.
const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) => Effect.succeed({ id: params.id }),
  defer: () => ({ views: Effect.as(Effect.sleep("200 millis"), 42) }),
  schema: Schema.Struct({ id: Schema.Number, views: Schema.Number }),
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
  Route.page(noteRoute, (note) =>
    h.p(() => {
      const views = note.data().views()
      return AsyncResult.isSuccess(views)
        ? `${views.value} views`
        : "counting views"
    }),
  ),
]

// One form, two functions: each button posts the row's fields to its own.
const pinNote = ServerFn.make("pinNote", {
  payload: { id: Schema.Number, pinned: Schema.Boolean },
})
const removeNote = ServerFn.make("removeNote", {
  payload: { id: Schema.Number },
})

const noteRow = (
  note: typeof Note.Type,
  pin: (input: typeof pinNote.payload.Type) => void,
  remove: (input: typeof removeNote.payload.Type) => void,
) =>
  h.form(
    h.input({ type: "hidden", name: "id", value: String(note.id) }),
    h.label(h.input({ type: "checkbox", name: "pinned" }), note.title),
    h.button({ ...pinNote.button(pin) }, "Save"),
    h.button({ ...removeNote.button(remove) }, "Delete"),
  )

// A file field: the form and the call post multipart/form-data.
const attachFile = ServerFn.make("attachFile", {
  payload: { id: Schema.Number, file: Schema.File },
  success: Schema.String,
})

const attachForm = (
  note: typeof Note.Type,
  attach: (input: typeof attachFile.payload.Type) => void,
) =>
  h.form(
    { ...attachFile.form(attach) },
    h.input({ type: "hidden", name: "id", value: String(note.id) }),
    h.input({ type: "file", name: "file", "aria-label": "File" }),
    h.button({ type: "submit" }, "Attach"),
  )

const attachments = serverFns(
  [
    attachFile.implement(({ id, file }) =>
      Effect.promise(() => file.text()).pipe(
        Effect.map((text) => `${id} ${file.name} ${file.type}: ${text}`),
      ),
    ),
  ],
  { root: rootRoute, pages: [] },
).pipe(Layer.provideMerge(Live.layer()))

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

// A handler reads the request it serves, and what a request middleware provides.
class Session extends Context.Service<Session, { readonly user: string }>()(
  "guide/server/Session",
) {}

const session = HttpRouter.middleware<{ provides: Session }>()((effect) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const user = request.cookies["user"] ?? "guest"
    return yield* Effect.provideService(effect, Session, { user })
  }),
).layer

const whoAmI = ServerFn.make("whoAmI", { payload: {}, success: Schema.String })

const signedIn = serverFns(
  [whoAmI.implement(() => Session.use(({ user }) => Effect.succeed(user)))],
  { root: rootRoute, pages },
).pipe(Layer.provide(session))

// main.ts: the browser.
export const browser = (container: HTMLElement) =>
  Layer.effectDiscard(start(container)).pipe(
    Layer.provide(Router.layer({ root: rootRoute, pages })),
    Layer.provide([History.layerBrowser, ServerFn.layerClient]),
    Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
  )

// vite.config.ts of an app on Cloudflare Workers: the same server entry, built as a Web Fetch handler.
export const workerConfig = defineConfig({
  plugins: [sigil({ server: { entry: "./src/server.ts", handler: "web" } })],
})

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
      expect(page).toContain(
        '<title>Notes</title><meta name="description" content="1 notes"><link rel="canonical" href="https://notes.test/notes"><link rel="alternate" hreflang="fr" href="https://notes.test/fr/notes"><script type="application/ld+json">{"@type":"CollectionPage","name":"Notes"}</script></head>',
      )
      expect(page).toContain(
        '<form method="post" action="/_sigil/fn/addNote" enctype="application/x-www-form-urlencoded">',
      )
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

it.effect(
  "one form, two functions: the pressed button's gets the fields, decoded",
  () =>
    Effect.gen(function* () {
      const calls: Array<string> = []
      const scene = yield* Scene.make(
        noteRow(
          { id: 1, title: "one" },
          (input) => calls.push(`pin ${input.id} ${input.pinned}`),
          (input) => calls.push(`remove ${input.id}`),
        ),
      )
      yield* scene.click(role("button", { name: "Save" }))
      yield* scene.click(role("checkbox", { name: "one" }))
      yield* scene.click(role("button", { name: "Save" }))
      yield* scene.click(role("button", { name: "Delete" }))
      // Without JavaScript each button posts the form to its own function.
      yield* scene
        .expect(role("button", { name: "Delete" }))
        .toHaveAttribute("formaction", "/_sigil/fn/removeNote")
      expect(calls).toEqual(["pin 1 false", "pin 1 true", "remove 1"])
    }).pipe(Effect.scoped),
)

it.live(
  "a streamed page: the slow part follows the page in the same response",
  () =>
    Effect.gen(function* () {
      const { fetch, dispose } = serve()
      yield* Effect.addFinalizer(() => Effect.promise(dispose))
      const response = yield* Effect.promise(() => fetch("/notes/1"))
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader()
      const first = yield* Effect.promise(() => reader.read())
      expect(first.value).toContain("<p>counting views</p>")
      expect(first.value).not.toContain("42 views")
      let rest = ""
      for (;;) {
        const read = yield* Effect.promise(() => reader.read())
        if (read.done) break
        rest += read.value
      }
      expect(rest).toContain("42 views")
      expect(rest.endsWith("</body></html>")).toBe(true)
    }).pipe(Effect.scoped),
)

it.effect(
  "a file field: the machine's call posts the file, the handler reads its bytes",
  () =>
    Effect.gen(function* () {
      const web = HttpRouter.toWebHandler(attachments, { disableLogger: true })
      yield* Effect.addFinalizer(() => Effect.promise(web.dispose))
      const attacher = valueMachine({
        name: "attach-file",
        task: {
          input: attachFile.payload,
          success: Schema.String,
          error: ServerFnError,
          run: ({ input }) => attachFile(input),
        },
      })
      const Attach = component(() =>
        Effect.gen(function* () {
          const attach = yield* useMachine(attacher)
          return h.section(
            attachForm({ id: 1, title: "one" }, (input) => attach.run(input)),
            h.output(() => attach.result() ?? ""),
          )
        }),
      )
      const scene = yield* Scene.make(Attach(), {
        layers: [
          ServerFn.layerClient.pipe(
            Layer.provide(FetchHttpClient.layer),
            Layer.provide(
              Layer.succeed(FetchHttpClient.Fetch, ((
                input: RequestInfo | URL,
                init?: RequestInit,
              ) =>
                web.handler(
                  new Request(
                    new URL(String(input), "http://notes.test"),
                    init,
                  ),
                )) as typeof globalThis.fetch),
            ),
          ),
        ],
      })
      // Without JavaScript the form posts multipart/form-data.
      yield* scene
        .expect(role("form"))
        .toHaveAttribute("enctype", "multipart/form-data")
      yield* scene.upload(label("File"), [
        new File(["hello"], "a.txt", { type: "text/plain" }),
      ])
      yield* scene.click(role("button", { name: "Attach" }))
      yield* scene
        .expect(role("status"))
        .toHaveText("1 a.txt text/plain: hello")
    }).pipe(Effect.scoped),
)

it.effect(
  "a handler reads the session a middleware made from the request",
  () =>
    Effect.gen(function* () {
      const web = HttpRouter.toWebHandler(
        signedIn.pipe(
          Layer.provideMerge(Db.layer),
          Layer.provideMerge(Live.layer()),
        ),
        { disableLogger: true },
      )
      yield* Effect.addFinalizer(() => Effect.promise(web.dispose))
      const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(
          new URL(String(input), "http://notes.test"),
          init,
        )
        request.headers.set("cookie", "user=ada")
        return web.handler(request)
      }
      const user = yield* whoAmI({}).pipe(
        Effect.provide(
          ServerFn.layerClient.pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                FetchHttpClient.layer,
                Layer.succeed(
                  FetchHttpClient.Fetch,
                  fetch as typeof globalThis.fetch,
                ),
                Reactivity.layer,
              ),
            ),
          ),
        ),
      )
      expect(user).toBe("ada")
    }).pipe(Effect.scoped),
)
