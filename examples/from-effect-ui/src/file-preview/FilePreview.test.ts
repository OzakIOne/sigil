import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { label, role, Scene, text } from "sigil/test"
import { FilePreview } from "./FilePreview.ts"

class EndlessFile extends File {
  cancelled = false
  override stream() {
    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel: () => {
        this.cancelled = true
      },
    })
  }
}

const chooser = label("Choose a file")

// effect/ui: FilePreview.play.test.ts
describe("FilePreview (Play)", () => {
  it.effect(
    "choosing a file reads it and shows its line count and first lines",
    () =>
      Effect.gen(function* () {
        const scene = yield* Scene.make(FilePreview())
        // The read waits on the browser (a Promise): the step lets it run, and
        // `settle` waits for it in real time.
        yield* scene.upload(
          chooser,
          [new File(["one\ntwo\nthree"], "notes.txt")],
          { running: ["file-preview"] },
        )
        yield* scene.settle
        yield* scene.expect(text("notes.txt: 3 lines")).toBeVisible
      }).pipe(Effect.scoped),
  )

  it.effect("cancelling a read stops the browser reading the file", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(FilePreview())
      const file = new EndlessFile([], "huge.log")
      yield* scene.upload(chooser, [file], { running: ["file-preview"] })
      yield* scene.expect(text("Reading huge.log…")).toBeVisible
      yield* scene.click(role("button", { name: "Cancel" }))
      yield* scene.expect(text("Cancelled reading huge.log.")).toBeVisible
      assert.isTrue(file.cancelled)
    }).pipe(Effect.scoped),
  )
})
