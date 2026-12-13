import { it } from "@effect/vitest"
import { Data, Deferred, Effect, Schema } from "effect"
import { Event } from "effect-machine"
import { expect } from "vitest"
import { component, h, render } from "sigil/dom"
import { taskMachine, useMachine, valueMachine } from "sigil/machine"

const click = (el: Element | null) =>
  el!.dispatchEvent(new MouseEvent("click", { bubbles: true }))

const Flag = Event({ Toggle: {}, Set: { to: Schema.Boolean } })
const open = valueMachine({
  value: Schema.Boolean,
  initial: false,
  event: Flag,
  update: (value, event) => (event._tag === "Toggle" ? !value : event.to),
})

it.effect("a value machine applies each event with update", () =>
  Effect.gen(function* () {
    const Toggle = component(() =>
      Effect.gen(function* () {
        const flag = yield* useMachine(open)
        return h.div(
          h.button({ onClick: () => flag.send(Flag.Toggle) }, "toggle"),
          h.button(
            { id: "on", onClick: () => flag.send(Flag.Set({ to: true })) },
            "on",
          ),
          h.p(flag.select((s) => (s.value ? "open" : "closed"))),
        )
      }),
    )
    const container = document.createElement("div")
    yield* render(Toggle(), container)
    const text = container.querySelector("p")!
    expect(text.textContent).toBe("closed")
    click(container.querySelector("button"))
    expect(text.textContent).toBe("open")
    click(container.querySelector("button"))
    expect(text.textContent).toBe("closed")
    click(container.querySelector("#on"))
    click(container.querySelector("#on"))
    expect(text.textContent).toBe("open")
  }).pipe(Effect.scoped),
)

const Step = Event({ Add: { by: Schema.Number } })
const counter = valueMachine({
  value: Schema.Number,
  initial: (start: number) => start,
  event: Step,
  update: (value, event) => value + event.by,
})

it.effect("a value machine's initial value can come from the input", () =>
  Effect.gen(function* () {
    const Counter = component(() =>
      Effect.gen(function* () {
        const count = yield* useMachine(counter, { input: 10 })
        return h.button(
          { onClick: () => count.send(Step.Add({ by: 2 })) },
          count.select((s) => s.value),
        )
      }),
    )
    const container = document.createElement("div")
    yield* render(Counter(), container)
    click(container.querySelector("button"))
    expect(container.textContent).toBe("12")
  }).pipe(Effect.scoped),
)

class Rejected extends Data.TaggedError("Rejected")<{
  readonly title: string
}> {}

/** A task whose every run waits for the test to settle it. */
const setup = () => {
  const runs: Array<{
    readonly title: string
    readonly done: Deferred.Deferred<number, Rejected>
  }> = []
  let interrupted = 0
  const save = taskMachine({
    input: Schema.String,
    success: Schema.Number,
    run: Effect.fnUntraced(
      function* (title: string) {
        const done = yield* Deferred.make<number, Rejected>()
        runs.push({ title, done })
        return yield* Deferred.await(done)
      },
      Effect.onInterrupt(() => Effect.sync(() => void interrupted++)),
    ),
  })
  const Saver = component(() =>
    Effect.gen(function* () {
      const saving = yield* useMachine(save)
      return h.div(
        h.button(
          {
            disabled: saving.select((s) => s._tag === "Running"),
            onClick: () => saving.send(save.run("note")),
          },
          "save",
        ),
        h.button({ id: "reset", onClick: () => saving.send(save.reset) }, "x"),
        h.p(
          saving.select((s) =>
            s._tag === "Done"
              ? `saved ${s.input} as ${s.value}`
              : s._tag === "Failed"
                ? `failed: ${(s.error as Rejected).title}`
                : s._tag,
          ),
        ),
      )
    }),
  )
  return { runs, Saver, interrupted: () => interrupted }
}

it.live(
  "a task machine runs once per click, ignores a click while running, and shows the result",
  () =>
    Effect.gen(function* () {
      const { runs, Saver } = setup()
      const container = document.createElement("div")
      yield* render(Saver(), container)
      const status = container.querySelector("p")!
      expect(status.textContent).toBe("Idle")
      click(container.querySelector("button"))
      click(container.querySelector("button"))
      yield* Effect.sleep(1)
      expect(runs).toHaveLength(1)
      expect(status.textContent).toBe("Running")
      expect(container.querySelector("button")!.disabled).toBe(true)
      yield* Deferred.succeed(runs[0]!.done, 4)
      yield* Effect.sleep(1)
      expect(status.textContent).toBe("saved note as 4")
      // From Done, a new click runs again.
      click(container.querySelector("button"))
      yield* Effect.sleep(1)
      expect(runs).toHaveLength(2)
      yield* Deferred.fail(runs[1]!.done, new Rejected({ title: "note" }))
      yield* Effect.sleep(1)
      expect(status.textContent).toBe("failed: note")
      click(container.querySelector("#reset"))
      expect(status.textContent).toBe("Idle")
    }).pipe(Effect.scoped),
)

it.live("the machine itself ignores Run while Running, button or not", () =>
  Effect.gen(function* () {
    const save = taskMachine({
      input: Schema.String,
      run: (title: string) => Effect.as(Effect.sleep(20), title),
    })
    const titles: Array<string> = []
    const Saver = component(() =>
      Effect.gen(function* () {
        const saving = yield* useMachine(save)
        saving.send(save.run("first"))
        saving.send(save.run("second"))
        return h.p(
          saving.select((s) => {
            if (s._tag === "Done") titles.push(s.input)
            return s._tag
          }),
        )
      }),
    )
    const container = document.createElement("div")
    yield* render(Saver(), container)
    yield* Effect.sleep(40)
    expect(container.textContent).toBe("Done")
    expect(titles).toEqual(["first"])
  }).pipe(Effect.scoped),
)

it.live("removing the component interrupts a running task", () =>
  Effect.gen(function* () {
    const { runs, Saver, interrupted } = setup()
    const container = document.createElement("div")
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* render(Saver(), container)
        click(container.querySelector("button"))
        yield* Effect.sleep(1)
        expect(runs).toHaveLength(1)
      }),
    )
    expect(interrupted()).toBe(1)
  }),
)

it("a task's input is typed, and a task with no input runs with no argument", () => {
  const ping = taskMachine({ run: () => Effect.succeed("pong") })
  expect(ping.run()).toMatchObject({ _tag: "Run" })
  const save = taskMachine({
    input: Schema.String,
    run: (title: string) => Effect.succeed(title.length),
  })
  // @ts-expect-error: save takes a string
  save.run(1)
  // @ts-expect-error: save needs its input
  save.run()
})
