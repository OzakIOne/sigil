import { Context, Effect, PubSub, Schema, Stream } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { h } from "sigil/dom"
import { component, For, provideService, Show } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { useTitle } from "../head.ts"
import { styles } from "../styles.ts"

/**
 * effect/ui's `interrupting-commands` example: concurrent fake uploads, each
 * cancellable, restartable, and a "Cancel all".
 *
 * effect/ui keeps every upload's status in one Model and runs each upload as
 * a `switch` Command grouped by `uploadId`, interrupted with
 * `Command.interrupt(UploadFile, { uploadId })`. A sigil machine's work
 * belongs to its state, and a machine is in one state, so each upload is its
 * own machine: `Uploading` runs the upload as its `.task`, and leaving it
 * (Cancel) interrupts it. The list's machine only holds which files were
 * started. What crosses between them (a "Cancel all" every row hears, and
 * which rows still upload) is a service the list gives its rows.
 */

export const UploadStatus = Schema.Literals(["Uploading", "Done", "Cancelled"])
export type UploadStatus = typeof UploadStatus.Type

export const Upload = Schema.Struct({
  id: Schema.Number,
  fileName: Schema.String,
  sizeMegabytes: Schema.Number,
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

/** What the list gives its rows: the "Cancel all" they listen to, and where they say they upload. */
export class UploadsContext extends Context.Service<
  UploadsContext,
  {
    readonly cancelAll: Stream.Stream<void>
    readonly began: (id: number) => Effect.Effect<void>
    readonly ended: (id: number) => Effect.Effect<void>
  }
>()("from-effect-ui/UploadsContext") {}

export const UploadState = State({
  Uploading: { upload: Upload },
  Done: { upload: Upload },
  Cancelled: { upload: Upload },
})
export const UploadEvent = Event({ Cancel: {}, Restart: {}, Completed: {} })

/** One upload. Done takes no event: cancelling a finished upload changes nothing. */
export const upload = Machine.make({
  name: "upload",
  state: UploadState,
  event: UploadEvent,
  initial: (upload: Upload) => UploadState.Uploading({ upload }),
})
  .task(
    UploadState.Uploading,
    ({ state }) =>
      Effect.sleep(state.upload.sizeMegabytes * MILLISECONDS_PER_MEGABYTE),
    { name: "upload-file", onSuccess: () => UploadEvent.Completed },
  )
  // While it uploads, the row counts as running and hears "Cancel all".
  .spawn(UploadState.Uploading, ({ state, self }) =>
    Effect.gen(function* () {
      const uploads = yield* UploadsContext
      const { id } = state.upload
      yield* Effect.acquireRelease(uploads.began(id), () => uploads.ended(id))
      yield* uploads.cancelAll.pipe(
        Stream.runForEach(() => self.send(UploadEvent.Cancel)),
      )
    }),
  )
  .on(UploadState.Uploading, UploadEvent.Completed, ({ state }) =>
    UploadState.Done({ upload: state.upload }),
  )
  .on(UploadState.Uploading, UploadEvent.Cancel, ({ state }) =>
    UploadState.Cancelled({ upload: state.upload }),
  )
  .on(UploadState.Cancelled, UploadEvent.Restart, ({ state }) =>
    UploadState.Uploading({ upload: state.upload }),
  )

/** The files started, and the ids of those still uploading (for "Cancel all"). */
export const uploads = valueMachine({
  name: "uploads",
  schema: Schema.Struct({
    uploadId: Schema.Number,
    uploads: Schema.Array(Upload),
    running: Schema.Array(Schema.Number),
  }),
  initial: { uploadId: 0, uploads: [], running: [] },
  events: {
    Start: {},
    Began: { id: Schema.Number },
    Ended: { id: Schema.Number },
  },
  on: {
    Start: (list) => {
      const file = FAKE_FILES[list.uploadId % FAKE_FILES.length]!
      return {
        ...list,
        uploadId: list.uploadId + 1,
        uploads: [
          ...list.uploads,
          {
            id: list.uploadId,
            fileName: file.name,
            sizeMegabytes: file.sizeMegabytes,
          },
        ],
      }
    },
    Began: (list, { id }) => ({ ...list, running: [...list.running, id] }),
    Ended: (list, { id }) => ({
      ...list,
      running: list.running.filter((running) => running !== id),
    }),
  },
})

const UploadRow = component((props: { readonly upload: Upload }) =>
  Effect.gen(function* () {
    const row = yield* useMachine(upload, { input: props.upload })
    const status = row.select((state) => state._tag)
    const { id, fileName, sizeMegabytes } = props.upload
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
          h.span({ class: styles.badge }, status),
          Show({
            when: () => status() === "Uploading",
            children: h.button(
              {
                class: styles.danger,
                "aria-label": `Cancel upload ${id}`,
                onClick: () => row.send.Cancel(),
              },
              "Cancel",
            ),
          }),
          Show({
            when: () => status() === "Cancelled",
            children: h.button(
              {
                class: styles.quiet,
                "aria-label": `Restart upload ${id}`,
                onClick: () => row.send.Restart(),
              },
              "Restart",
            ),
          }),
        ),
      ),
      Show({
        when: () => status() === "Uploading",
        children: h.progress({ "aria-label": `Uploading ${fileName}` }),
      }),
    )
  }),
)

export const Uploads = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(uploads)
    const started = list.project((value) => value.uploads)
    const anyRunning = list.select((value) => value.running.length > 0)
    // A "Cancel all" is a message to every row: a PubSub the component owns.
    const cancelAll = yield* PubSub.unbounded<void>()
    useTitle(() => "Effect UI Interrupting Commands Example")
    const context = UploadsContext.of({
      cancelAll: Stream.fromPubSub(cancelAll),
      began: (id) => Effect.sync(() => list.send.Began({ id })),
      ended: (id) => Effect.sync(() => list.send.Ended({ id })),
    })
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
            {
              class: styles.danger,
              onClick: () => {
                PubSub.publishUnsafe(cancelAll, undefined)
              },
            },
            "Cancel all",
          ),
        }),
      ),
      Show({
        when: () => started().length > 0,
        fallback: h.p(
          { class: styles.muted },
          "Nothing here yet. Start an upload.",
        ),
        children: h.ul(
          { class: styles.list },
          provideService(
            For({
              each: started,
              children: (row) =>
                UploadRow({
                  upload: {
                    id: row.id,
                    fileName: row.fileName,
                    sizeMegabytes: row.sizeMegabytes,
                  },
                }),
            }),
            UploadsContext,
            context,
          ),
        ),
      }),
    )
  }),
)
