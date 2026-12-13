import { Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { Api, Invoice } from "./Api.ts"

/**
 * The invoice form as a statechart. The draft and the last saved version
 * are state; "unsaved changes" is derived from it (`dirty`). `Leaving` is
 * the navigation blocker's question: the page's `Router.block` sends `Leave`
 * while the draft is dirty and waits here for the user's answer, `Stay`
 * (back to `Editing`) or `Discard` (`Left`: the navigation goes on).
 */
const fields = {
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String,
  savedTitle: Schema.String,
  savedBody: Schema.String,
}

export const EditorState = State({
  Editing: { ...fields, outcome: Schema.Literals(["none", "saved", "failed"]) },
  Saving: fields,
  Leaving: fields,
  Left: fields,
})
export type EditorState = typeof EditorState.Type

export const EditorEvent = Event({
  Title: { title: Schema.String },
  Body: { body: Schema.String },
  Save: {},
  Saved: { invoice: Invoice },
  Failed: {},
  Leave: {},
  Stay: {},
  Discard: {},
})

const draftOf = (state: EditorState) => ({
  id: state.id,
  title: state.title,
  body: state.body,
  savedTitle: state.savedTitle,
  savedBody: state.savedBody,
})

/** Whether the draft differs from the last saved version. */
export const dirty = (state: EditorState) =>
  state.title !== state.savedTitle || state.body !== state.savedBody

export const editor = Machine.make({
  name: "invoice-editor",
  state: EditorState,
  event: EditorEvent,
  initial: (invoice: Invoice) =>
    EditorState.Editing({
      id: invoice.id,
      title: invoice.title,
      body: invoice.body,
      savedTitle: invoice.title,
      savedBody: invoice.body,
      outcome: "none",
    }),
})
  .on(EditorState.Editing, EditorEvent.Title, ({ state, event }) =>
    EditorState.Editing({ ...state, title: event.title, outcome: "none" }),
  )
  .on(EditorState.Editing, EditorEvent.Body, ({ state, event }) =>
    EditorState.Editing({ ...state, body: event.body, outcome: "none" }),
  )
  .on(EditorState.Editing, EditorEvent.Save, ({ state }) =>
    EditorState.Saving(draftOf(state)),
  )
  .task(
    EditorState.Saving,
    ({ state }) =>
      Api.use((api) =>
        api.patchInvoice(
          new Invoice({ id: state.id, title: state.title, body: state.body }),
        ),
      ),
    {
      onSuccess: (invoice) => EditorEvent.Saved({ invoice }),
      onFailure: () => EditorEvent.Failed,
    },
  )
  .on(EditorState.Saving, EditorEvent.Saved, ({ state, event }) =>
    EditorState.Editing({
      ...draftOf(state),
      savedTitle: event.invoice.title,
      savedBody: event.invoice.body,
      outcome: "saved",
    }),
  )
  .on(EditorState.Saving, EditorEvent.Failed, ({ state }) =>
    EditorState.Editing({ ...draftOf(state), outcome: "failed" }),
  )
  .on(EditorState.Editing, EditorEvent.Leave, ({ state }) =>
    EditorState.Leaving(draftOf(state)),
  )
  .on(EditorState.Leaving, EditorEvent.Stay, ({ state }) =>
    EditorState.Editing({ ...draftOf(state), outcome: "none" }),
  )
  .on(EditorState.Leaving, EditorEvent.Discard, ({ state }) =>
    EditorState.Left(draftOf(state)),
  )
