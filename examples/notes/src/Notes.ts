import { Context, Effect, Layer, Ref, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { key } from "./keys.ts"

export class Note extends Schema.Class<Note>("Note")({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String,
}) {}

export class NoteNotFound extends Schema.TaggedError<NoteNotFound>()(
  "NoteNotFound",
  {
    id: Schema.Number,
  },
) {}

/**
 * A fake backend with latency, so pending UI, preloading and cancellation are
 * visible. A write invalidates the `"notes"` reactivity key, which reloads
 * every loader that lists notes.
 */
export class Notes extends Context.Service<
  Notes,
  {
    readonly list: (query: string) => Effect.Effect<ReadonlyArray<Note>>
    readonly get: (id: number) => Effect.Effect<Note, NoteNotFound>
    readonly create: (title: string) => Effect.Effect<Note>
  }
>()("sigil-notes/Notes") {
  static readonly layer = Layer.effect(
    Notes,
    Effect.gen(function* () {
      const store = yield* Ref.make<ReadonlyArray<Note>>([
        new Note({
          id: 1,
          title: "Signals",
          body: "Writes push marks, reads pull values.",
        }),
        new Note({
          id: 2,
          title: "Statecharts",
          body: "Effects live as long as their state.",
        }),
        new Note({
          id: 3,
          title: "Routing",
          body: "beforeLoad is middleware, loaders are handlers.",
        }),
      ])
      const reactivity = yield* Reactivity.Reactivity
      const latency = (ms: number) => Effect.sleep(ms)
      return Notes.of({
        list: Effect.fn("Notes.list")(function* (query: string) {
          yield* latency(250)
          const notes = yield* Ref.get(store)
          return notes.filter((note) =>
            note.title.toLowerCase().includes(query.toLowerCase()),
          )
        }),
        get: Effect.fn("Notes.get")(function* (id: number) {
          yield* latency(id === 3 ? 1600 : 400)
          const note = (yield* Ref.get(store)).find((note) => note.id === id)
          if (note === undefined) return yield* new NoteNotFound({ id })
          return note
        }),
        create: Effect.fn("Notes.create")(
          function* (title: string) {
            yield* latency(300)
            const notes = yield* Ref.get(store)
            const note = new Note({ id: notes.length + 1, title, body: "" })
            yield* Ref.set(store, [...notes, note])
            return note
          },
          (effect) => reactivity.mutation([key("notes")], effect),
        ),
      })
    }),
  )
}
