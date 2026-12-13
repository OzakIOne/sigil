import { Effect, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Router } from "sigil/router"
import { Draft, Notes } from "./Notes.ts"
import { homeRoute, noteRoute } from "./routes.ts"

/**
 * The note editor: SolidStart's `NoteEditor`, whose title and body are two
 * signals and whose `saveNote` / `deleteNote` actions end in a `redirect`.
 * Here the draft is the machine's state, saving and deleting are states
 * whose task writes then navigates, and a second click while one runs does
 * nothing (no `Save` in `Saving`). `id` is `null` for a new note.
 */

const fields = { id: Schema.NullOr(Schema.Number), draft: Draft }

export const EditorState = State({
  Editing: { ...fields, error: Schema.NullOr(Schema.String) },
  Saving: fields,
  Deleting: fields,
})
export type EditorState = typeof EditorState.Type

export const EditorEvent = Event({
  Title: { title: Schema.String },
  Body: { body: Schema.String },
  Save: {},
  Delete: {},
  Failed: { reason: Schema.String },
})

export const editor = Machine.make({
  name: "editor",
  state: EditorState,
  event: EditorEvent,
  initial: (input: { readonly id: number | null; readonly draft: Draft }) =>
    EditorState.Editing({ ...input, error: null }),
})
  .on(EditorState.Editing, EditorEvent.Title, ({ state, event }) =>
    EditorState.Editing.with(state, {
      draft: { ...state.draft, title: event.title },
    }),
  )
  .on(EditorState.Editing, EditorEvent.Body, ({ state, event }) =>
    EditorState.Editing.with(state, {
      draft: { ...state.draft, body: event.body },
    }),
  )
  // Solid's form has `required` on the title: an empty one is not saved.
  .on(EditorState.Editing, EditorEvent.Save, ({ state }) =>
    state.draft.title.trim() === ""
      ? EditorState.Editing.with(state, { error: "A note needs a title." })
      : EditorState.Saving({ id: state.id, draft: state.draft }),
  )
  .on(EditorState.Editing, EditorEvent.Delete, ({ state }) =>
    state.id === null
      ? state
      : EditorState.Deleting({ id: state.id, draft: state.draft }),
  )
  .on(
    [EditorState.Saving, EditorState.Deleting],
    EditorEvent.Failed,
    ({ state, event }) =>
      EditorState.Editing({
        id: state.id,
        draft: state.draft,
        error: event.reason,
      }),
  )
  // `return redirect(`/notes/${id}`)`: the page this one is replaced by. Its
  // success sends no event: the navigation leaves the page and stops this actor.
  .task(
    EditorState.Saving,
    Effect.fnUntraced(function* ({ state }) {
      const id = yield* Notes.use((notes) =>
        notes.save(state.id ?? undefined, state.draft),
      )
      yield* Router.use((router) =>
        router.navigate(noteRoute, { params: { id } }),
      )
    }),
    {
      onFailure: (error) => EditorEvent.Failed({ reason: error.reason }),
    },
  )
  .task(
    EditorState.Deleting,
    Effect.fnUntraced(function* ({ state }) {
      if (state.id !== null)
        yield* Notes.use((notes) => notes.remove(state.id!))
      yield* Router.use((router) => router.navigate(homeRoute))
    }),
    {
      onFailure: (error) => EditorEvent.Failed({ reason: error.reason }),
    },
  )
