import { Effect, Schema } from "effect"
import { h } from "sigil/dom"
import {
  Event,
  Machine,
  type Projected,
  type Senders,
  State,
  useMachine,
} from "sigil/machine"
import { component, For, Show } from "sigil/render"
import { useTitle } from "../head.ts"
import { styles } from "../styles.ts"

/**
 * effect/ui's `interrupting-commands` example: concurrent fake uploads, each
 * cancellable, restartable, and a "Cancel all".
 *
 * effect/ui keeps every upload's status in one Model and runs each upload as
 * a `switch` Command grouped by `uploadId`, interrupted with
 * `Command.interrupt(UploadFile, { uploadId })`. Here the list is one
 * machine too: each upload's status is in its state, and `.each` runs one
 * upload per row whose status is `Uploading`, keyed by its id. Cancelling is
 * a transition that marks the row `Cancelled`: it leaves the list `.each`
 * reads, so its upload is interrupted. "Cancel all" marks them all.
 */

export const UploadStatus = Schema.Literals(["Uploading", "Done", "Cancelled"])
export type UploadStatus = typeof UploadStatus.Type

export const Upload = Schema.Struct({
  id: Schema.Number,
  fileName: Schema.String,
  sizeMegabytes: Schema.Number,
  status: UploadStatus,
})
export type Upload = typeof Upload.Type

export interface FakeFile {
  readonly name: string
  readonly sizeMegabytes: number
}

export const FAKE_FILES: ReadonlyArray<FakeFile> = [
  { name: "vacation-photos.zip", sizeMegabytes: 48 },
  { name: "demo-recording.mp4", sizeMegabytes: 87 },
  { name: "quarterly-report.pdf", sizeMegabytes: 12 },
  { name: "design-assets.sketch", sizeMegabytes: 34 },
  { name: "database-backup.sql", sizeMegabytes: 61 },
]

export const MILLISECONDS_PER_MEGABYTE = 100

export const UploadsState = State({
  Ready: { nextId: Schema.Number, uploads: Schema.Array(Upload) },
})
type Ready = typeof UploadsState.Type

export const UploadsEvent = Event({
  Start: {},
  Cancel: { id: Schema.Number },
  Restart: { id: Schema.Number },
  CancelAll: {},
  Completed: { id: Schema.Number },
})
type UploadsEvent = typeof UploadsEvent.Type

/** The row `id` goes `from` → `to`; a row in another status is left as it is. */
const mark = (state: Ready, id: number, from: UploadStatus, to: UploadStatus) =>
  UploadsState.Ready({
    ...state,
    uploads: state.uploads.map((row) =>
      row.id === id && row.status === from ? { ...row, status: to } : row,
    ),
  })

export const uploads = Machine.make({
  name: "uploads",
  state: UploadsState,
  event: UploadsEvent,
  initial: UploadsState.Ready({ nextId: 0, uploads: [] }),
})
  .on(UploadsState.Ready, UploadsEvent.Start, ({ state }) => {
    const file = FAKE_FILES[state.nextId % FAKE_FILES.length]!
    return UploadsState.Ready({
      nextId: state.nextId + 1,
      uploads: [
        ...state.uploads,
        {
          id: state.nextId,
          fileName: file.name,
          sizeMegabytes: file.sizeMegabytes,
          status: "Uploading",
        },
      ],
    })
  })
  // A finished upload is not cancelled: `mark` leaves it Done.
  .on(UploadsState.Ready, UploadsEvent.Cancel, ({ state, event }) =>
    mark(state, event.id, "Uploading", "Cancelled"),
  )
  .on(UploadsState.Ready, UploadsEvent.Restart, ({ state, event }) =>
    mark(state, event.id, "Cancelled", "Uploading"),
  )
  .on(UploadsState.Ready, UploadsEvent.Completed, ({ state, event }) =>
    mark(state, event.id, "Uploading", "Done"),
  )
  .on(UploadsState.Ready, UploadsEvent.CancelAll, ({ state }) =>
    UploadsState.Ready({
      ...state,
      uploads: state.uploads.map((row) =>
        row.status === "Uploading" ? { ...row, status: "Cancelled" } : row,
      ),
    }),
  )
  // One upload per row that is Uploading: a row that stops being one is interrupted.
  .each(UploadsState.Ready, {
    name: "upload-file",
    items: (state) => state.uploads.filter((row) => row.status === "Uploading"),
    key: (row) => row.id,
    run: ({ item }) =>
      Effect.sleep(item.sizeMegabytes * MILLISECONDS_PER_MEGABYTE).pipe(
        Effect.as(UploadsEvent.Completed({ id: item.id })),
      ),
  })

const UploadRow = component(
  (props: {
    readonly row: Projected<Upload>
    readonly send: Senders<UploadsEvent>
  }) => {
    const { row, send } = props
    const { id, fileName, sizeMegabytes } = row
    return h.li(
      { class: styles.card },
      h.div(
        { class: styles.spread },
        h.div(
          { class: styles.row },
          h.strong(fileName),
          h.span({ class: styles.muted }, `${sizeMegabytes} MB`),
        ),
        h.div(
          { class: styles.row },
          h.span({ class: styles.badge }, () => row.status),
          Show({
            when: () => row.status === "Uploading",
            children: h.button(
              {
                class: styles.danger,
                "aria-label": `Cancel upload ${id}`,
                onClick: () => send.Cancel({ id }),
              },
              "Cancel",
            ),
          }),
          Show({
            when: () => row.status === "Cancelled",
            children: h.button(
              {
                class: styles.quiet,
                "aria-label": `Restart upload ${id}`,
                onClick: () => send.Restart({ id }),
              },
              "Restart",
            ),
          }),
        ),
      ),
      Show({
        when: () => row.status === "Uploading",
        children: h.progress({ "aria-label": `Uploading ${fileName}` }),
      }),
    )
  },
)

export const Uploads = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(uploads)
    const rows = list.project((state) => state.uploads)
    const anyRunning = list.select((state) =>
      state.uploads.some((row) => row.status === "Uploading"),
    )
    useTitle(() => "Effect UI Interrupting Commands Example")
    return h.div(
      { class: styles.page },
      h.h1({ class: styles.title }, "File Uploads"),
      h.div(
        { class: styles.row },
        h.button(
          { class: styles.button, onClick: () => list.send.Start() },
          "Upload a file",
        ),
        Show({
          when: anyRunning,
          children: h.button(
            { class: styles.danger, onClick: () => list.send.CancelAll() },
            "Cancel all",
          ),
        }),
      ),
      Show({
        when: () => rows().length > 0,
        fallback: h.p(
          { class: styles.muted },
          "Nothing here yet. Start an upload.",
        ),
        children: h.ul(
          { class: styles.list },
          For({
            each: rows,
            key: (row) => row.id,
            children: (row) => UploadRow({ row, send: list.send }),
          }),
        ),
      }),
    )
  }),
)
