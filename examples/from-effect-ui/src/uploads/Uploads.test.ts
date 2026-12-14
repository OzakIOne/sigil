import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { simulate } from "sigil/machine"
import { role, Scene, text } from "sigil/test"
import {
  FAKE_FILES,
  MILLISECONDS_PER_MEGABYTE,
  uploads,
  UploadsEvent,
  Uploads,
} from "./Uploads.ts"

const [firstFile, secondFile] = FAKE_FILES
const firstMs = firstFile!.sizeMegabytes * MILLISECONDS_PER_MEGABYTE

const uploadButton = role("button", { name: "Upload a file" })
const cancel = (id: number) => role("button", { name: `Cancel upload ${id}` })
const restart = (id: number) => role("button", { name: `Restart upload ${id}` })
const cancelAll = role("button", { name: "Cancel all" })
const statuses = role("listitem")

const statusesOf = (state: typeof uploads.stateSchema.Type) =>
  state.uploads.map((row) => row.status)

// effect/ui: Uploads.story.test.ts. A Story asserts the Commands `update`
// returns (`expectExact`, `interrupted`) and resolves them by hand. A sigil
// machine's work follows its state (`.each` runs one upload per Uploading
// row), so the transitions are checked with `simulate` (no work runs) and the
// interruption through the page.
describe("uploads machine (Story)", () => {
  it.effect(
    "cancelling an upload marks it Cancelled; restarting uploads again",
    () =>
      Effect.gen(function* () {
        const result = yield* simulate(uploads, [
          UploadsEvent.Start,
          UploadsEvent.Cancel({ id: 0 }),
          UploadsEvent.Restart({ id: 0 }),
          UploadsEvent.Completed({ id: 0 }),
        ])
        assert.deepStrictEqual(result.states.map(statusesOf), [
          [],
          ["Uploading"],
          ["Cancelled"],
          ["Uploading"],
          ["Done"],
        ])
      }),
  )

  it.effect("cancelling a finished upload changes nothing", () =>
    Effect.gen(function* () {
      const result = yield* simulate(uploads, [
        UploadsEvent.Start,
        UploadsEvent.Completed({ id: 0 }),
        UploadsEvent.Cancel({ id: 0 }),
        UploadsEvent.Restart({ id: 0 }),
      ])
      assert.deepStrictEqual(statusesOf(result.finalState), ["Done"])
    }),
  )

  it.effect("cancel all marks only the running uploads", () =>
    Effect.gen(function* () {
      const result = yield* simulate(uploads, [
        UploadsEvent.Start,
        UploadsEvent.Start,
        UploadsEvent.Completed({ id: 1 }),
        UploadsEvent.CancelAll,
      ])
      assert.deepStrictEqual(statusesOf(result.finalState), [
        "Cancelled",
        "Done",
      ])
    }),
  )
})

// effect/ui: Uploads.scene.test.ts (view + update, Commands resolved by
// hand with `.resolve(UploadFile, …)`). A sigil scene runs the real work on
// the TestClock: `scene.advance` stands in for `resolve`.
describe("Uploads (Scene)", () => {
  it.effect("the initial view shows the start button and an empty state", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(Uploads())
      yield* scene.expect(role("heading", { name: "File Uploads" })).toBeVisible
      yield* scene.expect(uploadButton).toBeVisible
      yield* scene.expect(text("Nothing here yet. Start an upload."))
        .toBeVisible
    }).pipe(Effect.scoped),
  )

  it.effect(
    "starting an upload shows an Uploading row with a cancel button",
    () =>
      Effect.gen(function* () {
        const scene = yield* Scene.make(Uploads())
        yield* scene.click(uploadButton, { running: ["uploads"] })
        yield* scene.expect(text(firstFile!.name)).toBeVisible
        yield* scene.expect(text("Uploading")).toBeVisible
        yield* scene.expect(cancel(0)).toBeVisible
        yield* scene.advance(firstMs)
        yield* scene.expect(text("Done")).toBeVisible
      }).pipe(Effect.scoped),
  )

  it.effect(
    "cancelling an upload marks it Cancelled and offers a restart",
    () =>
      Effect.gen(function* () {
        const scene = yield* Scene.make(Uploads())
        yield* scene.click(uploadButton, { running: ["uploads"] })
        yield* scene.click(cancel(0))
        yield* scene.expect(text("Cancelled")).toBeVisible
        // The cancelled upload never completes, however long we wait.
        yield* scene.advance(firstMs * 2)
        yield* scene.expect(text("Cancelled")).toBeVisible
        yield* scene.click(restart(0), { running: ["uploads"] })
        yield* scene.expect(text("Uploading")).toBeVisible
        yield* scene.advance(firstMs)
        yield* scene.expect(text("Done")).toBeVisible
      }).pipe(Effect.scoped),
  )

  it.effect(
    "the cancel all button appears only while an upload is running",
    () =>
      Effect.gen(function* () {
        const scene = yield* Scene.make(Uploads())
        yield* scene.expect(cancelAll).toBeAbsent
        yield* scene.click(uploadButton, { running: ["uploads"] })
        yield* scene.click(cancelAll)
        yield* scene.expect(cancelAll).toBeAbsent
        yield* scene.expect(text("Cancelled")).toBeVisible
      }).pipe(Effect.scoped),
  )
})

// The Story cases that span several uploads, through the page.
describe("Uploads (Story cases, as scenes)", () => {
  it.effect("cancelling one upload leaves the other running", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(Uploads())
      yield* scene.click(uploadButton, { running: ["uploads"] })
      yield* scene.click(uploadButton, { running: ["uploads"] })
      yield* scene.click(cancel(0))
      yield* scene.advance(
        secondFile!.sizeMegabytes * MILLISECONDS_PER_MEGABYTE,
      )
      yield* scene.expect(statuses).toHaveTexts([/Cancelled/, /Done/])
    }).pipe(Effect.scoped),
  )

  it.effect("the scene waits for every upload, not only the first to end", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(Uploads())
      yield* scene.click(uploadButton, { running: ["uploads"] })
      yield* scene.click(uploadButton, { running: ["uploads"] })
      yield* scene.settle
      yield* scene.expect(statuses).toHaveTexts([/Done/, /Done/])
    }).pipe(Effect.scoped),
  )

  it.effect("cancel all interrupts every running upload and only those", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(Uploads())
      yield* scene.click(uploadButton, { running: ["uploads"] })
      yield* scene.click(uploadButton, { running: ["uploads"] })
      yield* scene.click(uploadButton, { running: ["uploads"] })
      // The third file (12 MB) finishes first.
      yield* scene.advance(1200)
      yield* scene.click(cancelAll)
      yield* scene.advance(10_000)
      yield* scene
        .expect(statuses)
        .toHaveTexts([/Cancelled/, /Cancelled/, /Done/])
    }).pipe(Effect.scoped),
  )
})
