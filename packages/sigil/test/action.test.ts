import { it } from "@effect/vitest"
import { Deferred, Effect } from "effect"
import { expect } from "vitest"
import { component, h, render } from "sigil/dom"
import { action, type ActionMode } from "sigil/signal"

/** Runs `write` twice in a row through an action of `mode`; each call waits for its own Deferred. */
const twice = Effect.fnUntraced(function* (mode: ActionMode | undefined) {
  const log: Array<string> = []
  const gates: Array<Deferred.Deferred<void>> = []
  let run!: (name: string) => void
  let pending!: () => boolean
  const Saver = component(() =>
    Effect.gen(function* () {
      const save = yield* action(
        (name: string) =>
          Effect.gen(function* () {
            log.push(`start ${name}`)
            const gate = yield* Deferred.make<void>()
            gates.push(gate)
            yield* Deferred.await(gate)
            log.push(`done ${name}`)
            return name
          }).pipe(
            Effect.onInterrupt(() =>
              Effect.sync(() => log.push(`stopped ${name}`)),
            ),
          ),
        ...(mode === undefined ? [] : [{ mode }]),
      )
      run = save.run
      pending = save.pending
      return h.p(() =>
        save.result()._tag === "Success"
          ? String((save.result() as { value: string }).value)
          : "",
      )
    }),
  )
  const container = document.createElement("div")
  yield* render(Saver(), container)
  run("first")
  run("second")
  yield* Effect.sleep(1)
  const open = Effect.gen(function* () {
    while (gates.length > 0) yield* Deferred.succeed(gates.shift()!, undefined)
    yield* Effect.sleep(1)
  })
  return { log, open, container, pending: () => pending() }
})

it.live(
  "by default a second call waits for the first: no write is cut off",
  () =>
    Effect.gen(function* () {
      const { log, open, container, pending } = yield* twice(undefined)
      expect(log).toEqual(["start first"])
      yield* open
      yield* open
      expect(log).toEqual([
        "start first",
        "done first",
        "start second",
        "done second",
      ])
      expect(container.textContent).toBe("second")
      expect(pending()).toBe(false)
    }).pipe(Effect.scoped),
)

it.live('mode "switch": a second call interrupts the first', () =>
  Effect.gen(function* () {
    const { log, open, container } = yield* twice("switch")
    yield* open
    expect(log.toSorted()).toEqual([
      "done second",
      "start first",
      "start second",
      "stopped first",
    ])
    expect(container.textContent).toBe("second")
  }).pipe(Effect.scoped),
)

it.live(
  'mode "concurrent": both calls run; pending until the last one ends',
  () =>
    Effect.gen(function* () {
      const { log, open, pending } = yield* twice("concurrent")
      expect(log).toEqual(["start first", "start second"])
      expect(pending()).toBe(true)
      yield* open
      expect(log).toEqual([
        "start first",
        "start second",
        "done first",
        "done second",
      ])
      expect(pending()).toBe(false)
    }).pipe(Effect.scoped),
)
