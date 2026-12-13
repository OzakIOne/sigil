import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Schema,
  Semaphore,
} from "effect"
import { KeyValueStore } from "effect/persistence"
import { Reactivity } from "effect/reactivity"
import { Route } from "sigil/router"

/**
 * The notes and where they live: SolidStart's `lib/api.ts`. There, each
 * function is a `"use server"` query or action; here they are one service,
 * kept in a `KeyValueStore` (localStorage in the browser, memory in tests).
 * Each write invalidates the keys of what it changed, so the loaders that
 * read them reload in place.
 */

export const Note = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String,
  /** Milliseconds since the epoch. */
  updatedAt: Schema.Number,
})
export type Note = typeof Note.Type

/** What the editor holds and saves. */
export const Draft = Schema.Struct({
  title: Schema.String,
  body: Schema.String,
})
export type Draft = typeof Draft.Type

export class NoteNotFound extends Schema.TaggedError<NoteNotFound>()(
  "NoteNotFound",
  { id: Schema.Number },
) {}

export class NotesUnavailable extends Schema.TaggedError<NotesUnavailable>()(
  "NotesUnavailable",
  { reason: Schema.String },
) {}

const Saved = Schema.Struct({ notes: Schema.Array(Note), next: Schema.Number })

/** The app's reactivity keys: the list, and one note. */
export const key = Route.keys<{
  readonly notes: void
  readonly note: number
}>()

export class Notes extends Context.Service<
  Notes,
  {
    readonly list: (
      search: string,
    ) => Effect.Effect<ReadonlyArray<Note>, NotesUnavailable>
    readonly get: (
      id: number,
    ) => Effect.Effect<Note, NoteNotFound | NotesUnavailable>
    /** Creates a note (no `id`) or replaces one; the note's id. */
    readonly save: (
      id: number | undefined,
      draft: Draft,
    ) => Effect.Effect<number, NotesUnavailable>
    readonly remove: (id: number) => Effect.Effect<void, NotesUnavailable>
  }
>()("solid-notes/Notes") {
  static readonly layer = Layer.effect(
    Notes,
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(
        yield* KeyValueStore.KeyValueStore,
        Saved,
      )
      const reactivity = yield* Reactivity.Reactivity
      const lock = yield* Semaphore.make(1)
      const unavailable = (error: { readonly message: string }) =>
        new NotesUnavailable({ reason: error.message })
      const read = store
        .get("notes")
        .pipe(
          Effect.map(Option.getOrElse(() => ({ notes: [], next: 0 }))),
          Effect.mapError(unavailable),
        )
      const write = (saved: typeof Saved.Type) =>
        store.set("notes", saved).pipe(Effect.mapError(unavailable))
      return Notes.of({
        list: (search) =>
          read.pipe(
            Effect.map(({ notes }) =>
              notes.filter((note) =>
                note.title.toLowerCase().includes(search.toLowerCase()),
              ),
            ),
          ),
        get: (id) =>
          read.pipe(
            Effect.flatMap(({ notes }) => {
              const note = notes.find((note) => note.id === id)
              return note === undefined
                ? Effect.fail(new NoteNotFound({ id }))
                : Effect.succeed(note)
            }),
          ),
        save: Effect.fnUntraced(function* (id, draft) {
          const saved = yield* read
          const updatedAt = yield* Clock.currentTimeMillis
          const own = id ?? saved.next
          const note = { id: own, ...draft, updatedAt }
          yield* write(
            id === undefined
              ? { notes: [...saved.notes, note], next: saved.next + 1 }
              : {
                  ...saved,
                  notes: saved.notes.map((old) => (old.id === id ? note : old)),
                },
          )
          yield* reactivity.invalidate([key("notes"), key("note", own)])
          return own
        }, lock.withPermits(1)),
        remove: Effect.fnUntraced(function* (id) {
          const saved = yield* read
          yield* write({
            ...saved,
            notes: saved.notes.filter((note) => note.id !== id),
          })
          yield* reactivity.invalidate([key("notes"), key("note", id)])
        }, lock.withPermits(1)),
      })
    }),
  )
}

const time = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
})
const day = new Intl.DateTimeFormat("en-US", {
  year: "2-digit",
  month: "numeric",
  day: "numeric",
})
const long = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

/** The sidebar's date: the time when it is today, else the day. */
export const shortDate = (at: number, now: number) =>
  day.format(at) === day.format(now) ? time.format(at) : day.format(at)

/** The preview's date: "13 Dec 2026, 19:52". */
export const longDate = (at: number) => long.format(at)
