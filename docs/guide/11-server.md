# Server

A sigil app renders on the server and starts in the browser on that page, with no glue to write: the server
entry answers page requests with `renderDocument`, the browser calls `start`, and data and writes are
**server functions**, typed calls defined once.

## Server functions

A server function is a name and Schemas: `payload` (the fields of a struct), `success` and `error`. Define it
in a module both sides import.

```ts snippets/server.test.ts
const listNotes = ServerFn.make("listNotes", {
  payload: {},
  success: Schema.Array(Note),
})

const addNote = ServerFn.make("addNote", {
  payload: { title: Schema.NonEmptyString },
  success: Note,
  error: TitleTaken,
})
```

Calling it, `addNote({ title })`, is an Effect that fails with the `error` Schema's type, or `ServerFnError`
when the call did not reach the server. A loader returns it:

```ts snippets/server.test.ts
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
```

A machine's task runs it. `addNote.form(send)` gives a `<form>` its `method` and `action`, so without
JavaScript it posts its fields to the server; with JavaScript, a submit whose fields `payload` decodes is
given to `send` instead:

```ts snippets/server.test.ts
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
```

Underneath it is an Effect RPC over HTTP (`POST /_sigil/fn`). Called from a page, the answer also carries the
new data of the page's loaders whose reactivity keys the write invalidated (a single-flight write): the list
shows the new note without loading it again. The form posts to `/_sigil/fn/addNote`, is decoded with the same
`payload`, and is answered with a `303` back to the page; fields the Schema refuses answer `400`.

Fields decode through the payload's form encoding, with and without JavaScript: a number input is a
`Schema.Number`, a checkbox a `Schema.Boolean` (unchecked posts nothing: `false`), a name posted several times a
`Schema.Array`, and an optional field left empty is absent. One form can call several functions: each submit
button spreads `fn.button(send)`, which posts the form to its own function (`formaction`) and, with JavaScript,
gives that function's decoded fields to its `send`:

```ts snippets/server.test.ts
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
```

Save posts `id=1&pinned=on` to `pinNote`, which gets `{ id: 1, pinned: true }`; Delete posts the same fields to
`removeNote`, which gets `{ id: 1 }`. A TodoMVC row is one such form, with a toggle and a delete button.

### Uploads

A payload field that is a `Schema.File` (optional, or a `Schema.Array(Schema.File)` for several) makes the
function an **upload**: its form gets `enctype="multipart/form-data"`, so without JavaScript the browser posts
the file input's files, and with JavaScript `send` gets each `File` as the input chose it. The call from the
browser posts `multipart/form-data` to `/_sigil/fn/<name>` instead of the JSON RPC: the other fields as JSON in
one part, each file in a part named by its field. Its answer is the RPC's, so a typed failure, single flight
and the invalidated keys work as for any call. The handler gets a web `File`: `name`, `type`, `size`, and its
bytes with `file.text()`, `file.arrayBuffer()` or `file.stream()`.

```ts snippets/server.test.ts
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
```

A file input left empty posts no file: a `Schema.File` field refuses it (`400` without JavaScript), an optional
one is absent and an array is empty. The server reads each file into memory before the handler runs.

## The server

`serverFns` takes each function's handler (`fn.implement`) and serves them. `ServerFns` is a request service:
an `HttpRouter` middleware gives it to each request of the routes this Layer is provided to, so during a server
render a loader that calls a function runs its handler in place, in the request's fiber. It needs `Live.layer()`,
the `Reactivity` that collects what a write invalidates and tells the other pages over the live channel. The
handlers' services are merged into the app's Layer (`Layer.provideMerge`): a request reads what the app's Layer
holds, so `HttpRouter.toWebHandler` and `HttpRouter.serve` refuse an app that leaves one out.

```ts snippets/server.test.ts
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
```

The server entry's `export default` is a Layer of `HttpRouter` routes. `renderDocument` answers a page request:
the page's HTML at the template's `<!--app-->` marker, the loader data the browser starts from, the page's
head (below), a `302` for a redirect and a `404` for a URL nothing matches. A route that loads without a `schema`
logs `SIGIL_DATA_NOT_SENT`: its data cannot go in the page, so the browser loads it again.

```ts snippets/server.test.ts
const server = (template: string) =>
  HttpRouter.add("GET", "/*", (request) =>
    renderDocument(request.url, { root: rootRoute, pages, template }),
  ).pipe(Layer.provideMerge(backend))
```

A handler runs in the request it serves: it reads it (`yield* HttpServerRequest.HttpServerRequest`, its cookies
and headers) and what a request middleware provides, such as the signed-in user. Provide the middleware to the
server functions and to the page routes; a call with no request (a render in a test, a background fiber) does not
compile until something gives it a `ServerFns`: `ServerFn.layerInPlace(handlers)` runs the handlers in place.

```ts snippets/server.test.ts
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
```

With `sigil({ server: "./src/server.ts" })` in `vite.config.ts`, the entry answers page requests in `vite dev`
and `vite preview`, and its `template` is `import template from "virtual:sigil/template"`: `index.html` with
Vite's asset tags (`/// <reference types="@sigil/vite/template" />` types it). `vite build` writes
`dist/client` and `dist/server`; `node dist/server/index.js` serves the app (on `PORT`, 3000 by default).

## On Cloudflare Workers

The **server handler** is what `vite build` makes of the server entry: a Node server (`server: "./src/server.ts"`,
the same as `handler: "node"`) or a Web Fetch handler, for Workers and other platforms that answer a `Request`
with a `Response`:

```ts snippets/server.test.ts
export const workerConfig = defineConfig({
  plugins: [sigil({ server: { entry: "./src/server.ts", handler: "web" } })],
})
```

The entry does not change. `vite build` writes `dist/client` and one module, `dist/server/index.js`, whose
`export default` is `{ fetch }` (`HttpRouter.toWebHandler` of the entry's routes): every dependency is in it,
and nothing comes from Node (no `node:` import, no `@effect/platform-node`). It does not serve files: the
platform serves `dist/client`, here Workers Assets. Turn off their HTML handling, or `/` would get
`dist/client/index.html`, the template, instead of the rendered page:

```jsonc
// wrangler.jsonc
{
  "name": "notes",
  "main": "dist/server/index.js",
  "compatibility_date": "2026-12-16",
  "assets": { "directory": "dist/client", "html_handling": "none" },
}
```

`vite dev` and `vite preview` run the same `fetch` in Node: each request becomes a `Request` and the `Response`
streams back; preview serves the files of `dist/client` first, as Workers
Assets do.

The entry's Layer is built when the module loads and kept for its life: on Workers, once per isolate.
What it holds is per isolate too: `Live.layer()`'s invalidations reach the browsers following that isolate's live
channel, and the `EventLog` and `Replay` record what ran there; a write served by another isolate is not seen.
Keep shared data in a store all isolates reach (D1, KV, a Durable Object).

## The head

A route's `meta` gives the page's **head**: `title`, `description`, `canonical`, `alternates` (`hreflang`
links, `x-default` included) and `jsonLd` (structured data, a list of JSON values), as `notesRoute` above
does.

The head is made from the shown matches' `meta`, root first: for `title`, `description`, `canonical` and
`alternates` the deepest route that gives one wins, and `jsonLd` adds up (a layout's `Organization`, then the
page's `Article`). `renderDocument` writes `<title>`, `<meta name="description">`, `<link rel="canonical">`,
`<link rel="alternate" hreflang>` and one `<script type="application/ld+json">` per entry, escaped (attribute
values, and `<` in JSON-LD), in place of the template's tags of the same kind; a kind the head leaves out keeps
the template's, and one the template lacks goes before `</head>`. `renderPage` returns it as `head`. In the
browser, `RouterView()` keeps `document.head` in sync on every navigation: it adopts the server's tags, and
removes those it wrote for a page when the next page leaves that kind out.

## The browser

`start(container)` waits until the router has settled on the server's data and hydrates `RouterView()`: it
adopts the server's nodes instead of drawing them, and no loader runs again. On a page the server did not
render, it renders the app.

```ts snippets/server.test.ts
export const browser = (container: HTMLElement) =>
  Layer.effectDiscard(start(container)).pipe(
    Layer.provide(Router.layer({ root: rootRoute, pages })),
    Layer.provide([History.layerBrowser, ServerFn.layerClient]),
    Layer.provide([FetchHttpClient.layer, Reactivity.layer]),
  )
```

## Streaming

`renderDocument` streams the page. A route's `defer` loads do not hold it back:

````ts snippets/server.test.ts
const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) => Effect.succeed({ id: params.id }),
  defer: () => ({ views: Effect.as(Effect.sleep("200 millis"), 42) }),
  schema: Schema.Struct({ id: Schema.Number, views: Schema.Number }),
})```

The navigation settles first, so a redirect, a `404` or a failed loader is decided before the first byte. Then
the first chunk goes out: the template with the page's head, the page drawn with what loaded (`counting
views`), and the router state with `views` marked `pending`. When `views` resolves, a second chunk carries its
value, encoded with the route's `schema` (a struct, so each field can be sent alone), and the HTML it changed.
An inline script puts that HTML in the page until `start` runs; `start` hydrates with the values that arrived
and gives the router the later ones, and the view draws them. The template's module scripts move after the page
and become `async`, so the app starts while the rest still streams. A client that disconnects closes the
request's Scope, which interrupts the loads still running. `renderPage` waits for every field instead.

## Raw HTML

`innerHTML` sets an element's content from a string (give it no children): the browser sets it, the server
prints it unescaped, and hydration adopts the nodes as drawn. Give it only HTML you trust or sanitized: it can
run scripts.
````
