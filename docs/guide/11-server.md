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

## The server

`serverFns` takes each function's handler (`fn.implement`) and serves them. During a server render, a loader
that calls one runs its handler in place. It needs `Live.layer()`, the `Reactivity` that collects what a write
invalidates and tells the other pages over the live channel.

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
the page's HTML at the template's `<!--app-->` marker, the loader data the browser starts from, the route's
title, a `302` for a redirect and a `404` for a URL nothing matches. A route that loads without a `schema`
logs `SIGIL_DATA_NOT_SENT`: its data cannot go in the page, so the browser loads it again.

```ts snippets/server.test.ts
const server = (template: string) =>
  HttpRouter.add("GET", "/*", (request) =>
    renderDocument(request.url, { root: rootRoute, pages, template }),
  ).pipe(Layer.provideMerge(backend))
```

With `sigil({ server: "./src/server.ts" })` in `vite.config.ts`, the entry answers page requests in `vite dev`
and `vite preview`, and its `template` is `import template from "virtual:sigil/template"`: `index.html` with
Vite's asset tags (`/// <reference types="@sigil/vite/template" />` types it). `vite build` writes
`dist/client` and `dist/server`; `node dist/server/index.js` serves the app (on `PORT`, 3000 by default).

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
the first chunk goes out: the template with the route's title, the page drawn with what loaded (`counting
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
