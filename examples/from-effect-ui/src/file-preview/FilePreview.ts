import { Effect, Schema, Stream } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { h } from "sigil/dom"
import { component } from "sigil/render"
import { useMachine } from "sigil/machine"
import { css } from "@sigil/design"
import { styles } from "../styles.ts"

/** Shown to assistive technology and to clicks through its label, not on screen. */
const srOnly = css.class({
  position: "absolute",
  $raw: {
    width: "1px",
    height: "1px",
    overflow: "hidden",
    clipPath: "inset(50%)",
  },
})

/**
 * effect/ui's `file-preview`: choose a text file, see its line count and
 * first lines; cancelling stops the browser reading it. effect/ui runs the
 * read as a `switch` Command (`HtmlFiles.readAsText`) interrupted with
 * `Command.interrupt(ReadFile)`; here it is `Reading`'s task, and leaving
 * `Reading` interrupts it, which cancels the file's stream.
 */

const HEAD_LINES = 10

export const Preview = State({
  NoFile: {},
  Reading: { name: Schema.String, file: Schema.instanceOf(File) },
  Read: { name: Schema.String, lines: Schema.Number, head: Schema.String },
  Cancelled: { name: Schema.String },
  Failed: { name: Schema.String },
})

export const PreviewEvent = Event({
  Chose: { file: Schema.instanceOf(File) },
  Cancel: {},
  Completed: { lines: Schema.Number, head: Schema.String },
  FailedRead: {},
})

class ReadError extends Schema.TaggedError<ReadError>()("ReadError", {}) {}

/** The file's text, read from its stream: interrupting the read cancels the stream. */
export const readAsText = (file: File): Effect.Effect<string, ReadError> =>
  Stream.fromReadableStream({
    evaluate: () => file.stream(),
    onError: () => new ReadError(),
  }).pipe(Stream.decodeText, Stream.mkString)

const choose = ({ event }: { readonly event: { readonly file: File } }) =>
  Preview.Reading({ name: event.file.name, file: event.file })

export const filePreview = Machine.make({
  name: "file-preview",
  state: Preview,
  event: PreviewEvent,
  initial: Preview.NoFile,
})
  .on(
    [Preview.NoFile, Preview.Read, Preview.Cancelled, Preview.Failed],
    PreviewEvent.Chose,
    choose,
  )
  // A new file while one is read: the old read stops (effect/ui's `switch`).
  .reenter(Preview.Reading, PreviewEvent.Chose, choose)
  .task(
    Preview.Reading,
    ({ state }) =>
      Effect.map(readAsText(state.file), (text) => {
        const lines = text.split("\n")
        return PreviewEvent.Completed({
          lines: lines.length,
          head: lines.slice(0, HEAD_LINES).join("\n"),
        })
      }),
    { name: "read-file", onFailure: () => PreviewEvent.FailedRead },
  )
  .on(Preview.Reading, PreviewEvent.Completed, ({ state, event }) =>
    Preview.Read({ name: state.name, ...event }),
  )
  .on(Preview.Reading, PreviewEvent.FailedRead, ({ state }) =>
    Preview.Failed({ name: state.name }),
  )
  .on(Preview.Reading, PreviewEvent.Cancel, ({ state }) =>
    Preview.Cancelled({ name: state.name }),
  )

type PreviewState = typeof Preview.Type

const status = (state: PreviewState, cancel: () => void) => {
  switch (state._tag) {
    case "NoFile":
      return h.p({ class: styles.muted }, "Choose a text file to preview it.")
    case "Reading":
      return h.div(
        { class: styles.spread },
        h.span(`Reading ${state.name}…`),
        h.button({ class: styles.danger, onClick: cancel }, "Cancel"),
      )
    case "Read":
      return h.section(
        { class: styles.card },
        h.h2({ class: styles.title }, `${state.name}: ${state.lines} lines`),
        h.pre({ class: styles.pre }, state.head),
      )
    case "Cancelled":
      return h.p({ class: styles.muted }, `Cancelled reading ${state.name}.`)
    case "Failed":
      return h.p({ class: styles.error }, `Couldn't read ${state.name}.`)
  }
}

export const FilePreview = component(() =>
  Effect.gen(function* () {
    const preview = yield* useMachine(filePreview)
    // A different view per state: rebuilt when the state changes.
    const current = preview.select((state) => state)
    return h.div(
      { class: styles.page },
      h.h1({ class: styles.title }, "File Preview"),
      h.label(
        { class: styles.button },
        "Choose a file",
        h.input({
          type: "file",
          class: srOnly,
          onChange: (event) => {
            const input = event.target as HTMLInputElement
            const file = input.files?.[0]
            input.value = ""
            if (file !== undefined) preview.send.Chose({ file })
          },
        }),
      ),
      h.div(() => status(current(), () => preview.send.Cancel())),
    )
  }),
)
