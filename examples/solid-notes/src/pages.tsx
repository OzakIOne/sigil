import { Clock, Effect } from "effect"
import { Show } from "sigil/render"
import { useMachine } from "sigil/machine"
import { Link, Outlet, Route, Router } from "sigil/router"
import { EditButton, Markdown, NoteList, SearchField } from "./components.tsx"
import { editor } from "./editor.ts"
import { rootRoute } from "./routes.ts"
import { type Draft, longDate } from "./Notes.ts"
import {
  editRoute,
  homeRoute,
  layoutRoute,
  missingRoute,
  newRoute,
  noteRoute,
} from "./routes.ts"

/** `app.tsx`'s `root`: the sidebar and the note viewer. */
const Layout = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof layoutRoute>,
) {
  const router = yield* Router
  const now = yield* Clock.currentTimeMillis
  // The loader's notes as a projection: a renamed note updates its row in
  // place (and flashes) instead of being drawn again, as Solid's `createAsyncStore` does.
  const notes = match.project()
  return (
    <div class="main">
      <section class="col sidebar">
        <section class="sidebar-header">
          <Link to={homeRoute}>
            <img
              class="logo"
              src="/logo.svg"
              width="22px"
              height="20px"
              alt=""
              role="presentation"
            />
          </Link>
          <strong>Solid Notes</strong>
        </section>
        <section class="sidebar-menu" role="menubar">
          <SearchField match={match} router={router} />
          <EditButton />
        </section>
        <nav>
          <NoteList
            notes={notes}
            searchText={() => match.search().searchText}
            now={now}
          />
        </nav>
      </section>
      <section class="col note-viewer">
        <Outlet />
      </section>
    </div>
  )
})

/** `(home).tsx` */
const Home = () => (
  <div class="note--empty-state">
    <span class="note-text--empty-state">
      Click a note on the left to view something! 🥺
    </span>
  </div>
)

/** `notes/[id]/(preview).tsx` */
const Preview = (note: Route.MatchHandle<typeof noteRoute>) => (
  <div class="note">
    <div class="note-header">
      <h1 class="note-title">{() => note.data().title}</h1>
      <div class="note-menu" role="menubar">
        <small class="note-updated-at" role="status">
          {() => `Last updated on ${longDate(note.data().updatedAt)}`}
        </small>
        <EditButton noteId={note.params.id} />
      </div>
    </div>
    <div class="note-preview">
      <Markdown source={() => note.data().body} />
    </div>
  </div>
)

/** `NoteEditor`: the draft and its preview, side by side. */
const Editor = Effect.fnUntraced(function* (id: number | null, draft: Draft) {
  const edit = yield* useMachine(editor, { input: { id, draft } })
  const { send } = edit
  const title = edit.select((state) => state.draft.title)
  const body = edit.select((state) => state.draft.body)
  const error = edit.select((state) =>
    state._tag === "Editing" ? state.error : null,
  )
  return (
    <div class="note-editor">
      <form
        class="note-editor-form"
        id="note-editor"
        autocomplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          send.Save()
        }}
      >
        <label class="offscreen" for="note-title-input">
          Enter a title for your note
        </label>
        <input
          id="note-title-input"
          type="text"
          placeholder="Title"
          value={title}
          onInput={(event) =>
            send.Title({ title: (event.target as HTMLInputElement).value })
          }
        />
        <label class="offscreen" for="note-body-input">
          Enter the body for your note
        </label>
        <textarea
          id="note-body-input"
          value={body}
          onInput={(event) =>
            send.Body({ body: (event.target as HTMLTextAreaElement).value })
          }
        />
      </form>
      <div class="note-editor-preview">
        <div class="note-editor-menu" role="menubar">
          <button
            class="note-editor-done"
            disabled={() => edit.matches("Saving")}
            type="submit"
            form="note-editor"
            role="menuitem"
          >
            <img
              src="/checkmark.svg"
              width="14px"
              height="10px"
              alt=""
              role="presentation"
            />
            Done
          </button>
          {id === null ? null : (
            <button
              class="note-editor-delete"
              disabled={() => edit.matches("Deleting")}
              role="menuitem"
              onClick={() => send.Delete()}
            >
              <img
                src="/cross.svg"
                width="10px"
                height="10px"
                alt=""
                role="presentation"
              />
              Delete
            </button>
          )}
        </div>
        <Show when={() => error() !== null}>
          <p role="alert">{() => error()}</p>
        </Show>
        <div class="label label--preview" role="status">
          Preview
        </div>
        <h1 class="note-title">{title}</h1>
        <div class="note-preview">
          <Markdown source={body} />
        </div>
      </div>
    </div>
  )
})

export const pages = [
  Route.page(layoutRoute, Layout),
  Route.page(homeRoute, Home),
  Route.page(newRoute, () => Editor(null, { title: "", body: "" })),
  Route.page(noteRoute, Preview),
  // The editor starts from the note as loaded; a reload while editing does not overwrite the draft.
  Route.page(editRoute, (note) =>
    Editor(note.params.id, {
      title: note.data().title,
      body: note.data().body,
    }),
  ),
  Route.page(missingRoute, () => <p>Redirecting…</p>),
] as const

export const app = { root: rootRoute, pages }
