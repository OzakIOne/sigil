import { Schema } from "effect"
import { ServerFn } from "sigil/fn"

/**
 * The calls the browser makes to the server, defined once: each runs its
 * handler on the server (`backend.ts`) and is an Effect in the browser.
 */

export class Note extends Schema.Class<Note>("Note")({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String,
}) {}

export class NoteNotFound extends Schema.TaggedError<NoteNotFound>()(
  "NoteNotFound",
  { id: Schema.Number },
) {}

export const listNotes = ServerFn.make("listNotes", {
  payload: { query: Schema.String },
  success: Schema.Array(Note),
})

export const getNote = ServerFn.make("getNote", {
  payload: { id: Schema.Number },
  success: Note,
  error: NoteNotFound,
})

export const createNote = ServerFn.make("createNote", {
  payload: { title: Schema.NonEmptyString },
  success: Note,
})
