import { it } from "@effect/vitest"
import { Deferred, Effect } from "effect"
import { expect } from "vitest"
import { component, h, render } from "sigil/dom"
import { action, type ActionMode, optimistic, signal } from "sigil/signal"

/**
 * A list whose server copy is `saved`; adding an item shows it at once and
 * writes it, and the write's outcome is decided by the test.
 */
const setup = (mode: ActionMode = "queue") => {
  const saved = signal<ReadonlyArray<string>>(["a"])
  const writes: Array<Deferred.Deferred<void, "rejected">> = []
  let add!: (item: string) => void
  const List = component(() =>
    Effect.gen(function* () {
      const list = optimistic(saved)
      const write = yield* action(
        (item: string) =>
          Effect.scoped(
            Effect.gen(function* () {
              yield* list.apply((items) => [...items, item])
              const done = yield* Deferred.make<void, "rejected">()
              writes.push(done)
              yield* Deferred.await(done)
            }),
          ),
        { mode },
      )
      add = write.run
      return h.p(() => list.value().join(","))
    }),
  )
  return { saved, writes, add: (item: string) => add(item), List }
}

it.live("an update shows at once and is dropped when the write fails", () =>
  Effect.gen(function* () {
    const { writes, add, List } = setup()
    const container = document.createElement("div")
    yield* render(List(), container)
    add("b")
    expect(container.textContent).toBe("a,b")
    yield* Deferred.fail(writes[0]!, "rejected")
    yield* Effect.sleep(1)
    expect(container.textContent).toBe("a")
  }).pipe(Effect.scoped),
)

it.live(
  "after a successful write the update stays until the source brings the value",
  () =>
    Effect.gen(function* () {
      const { saved, writes, add, List } = setup()
      const container = document.createElement("div")
      yield* render(List(), container)
      add("b")
      yield* Deferred.succeed(writes[0]!, undefined)
      yield* Effect.sleep(1)
      // The reload has not come back yet: still shown, no flash of the old list.
      expect(container.textContent).toBe("a,b")
      saved.set(["a", "b"])
      yield* Effect.sleep(1)
      // The source has it now; the update is gone, so "b" is not shown twice.
      expect(container.textContent).toBe("a,b")
      saved.set(["a", "b", "c"])
      expect(container.textContent).toBe("a,b,c")
    }).pipe(Effect.scoped),
)

it.live(
  "an interrupted write drops its update; removing the component drops all",
  () =>
    Effect.gen(function* () {
      const { writes, add, List } = setup("switch")
      const container = document.createElement("div")
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* render(List(), container)
          add("b")
          // A switch action: the next call interrupts the write of "b".
          add("c")
          yield* Effect.sleep(1)
          expect(container.textContent).toBe("a,c")
          expect(writes).toHaveLength(2)
        }),
      )
      expect(container.textContent).toBe("")
    }),
)
