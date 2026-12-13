import { it } from "@effect/vitest"
import { Data, Deferred, Effect, Schema } from "effect"
import { simulate } from "effect-machine"
import { expect } from "vitest"
import { component, h, render } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"

const click = (el: Element | null) =>
  el!.dispatchEvent(new MouseEvent("click", { bubbles: true }))

const input = (el: Element | null, value: string) => {
  ;(el as HTMLInputElement).value = value
  el!.dispatchEvent(new InputEvent("input", { bubbles: true }))
}

const open = valueMachine({
  value: Schema.Boolean,
  initial: false,
  events: { Toggle: {}, Set: { to: Schema.Boolean } },
  update: (value, event) => (event._tag === "Toggle" ? !value : event.to),
})

it.effect("a value machine applies each event with update", () =>
  Effect.gen(function* () {
    const Toggle = component(() =>
      Effect.gen(function* () {
        const flag = yield* useMachine(open)
        return h.div(
          h.button({ onClick: () => flag.send(open.events.Toggle) }, "toggle"),
          h.button(
            {
              id: "on",
              onClick: () => flag.send(open.events.Set({ to: true })),
            },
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

const counter = valueMachine({
  value: Schema.Number,
  initial: (start: number) => start,
  events: { Add: { by: Schema.Number } },
  update: (value, event) => value + event.by,
})

it.effect("the initial value can come from the input", () =>
  Effect.gen(function* () {
    const Counter = component(() =>
      Effect.gen(function* () {
        const count = yield* useMachine(counter, { input: 10 })
        return h.button(
          { onClick: () => count.send(counter.events.Add({ by: 2 })) },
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

/** A form: a title edited by the user, saved by `run`; every save waits for the test to settle it. */
const setup = () => {
  const runs: Array<{
    readonly title: string
    readonly done: Deferred.Deferred<number, Rejected>
  }> = []
  let interrupted = 0
  const form = valueMachine({
    value: Schema.String,
    initial: "",
    events: { Typed: { title: Schema.String } },
    update: (_, event) => event.title,
    success: Schema.Number,
    failure: Schema.Any as Schema.Codec<Rejected, unknown>,
    run: Effect.fnUntraced(
      function* (title: string) {
        const done = yield* Deferred.make<number, Rejected>()
        runs.push({ title, done })
        return yield* Deferred.await(done)
      },
      Effect.onInterrupt(() => Effect.sync(() => void interrupted++)),
    ),
  })
  const Form = component(() =>
    Effect.gen(function* () {
      const saving = yield* useMachine(form)
      return h.div(
        h.input({
          value: saving.select((s) => s.value),
          onInput: (event) =>
            saving.send(
              form.events.Typed({
                title: (event.target as HTMLInputElement).value,
              }),
            ),
        }),
        h.button(
          {
            disabled: saving.select((s) => s._tag === "Running"),
            onClick: () => saving.send(form.run),
          },
          "save",
        ),
        h.button({ id: "reset", onClick: () => saving.send(form.reset) }, "x"),
        h.p(
          saving.select((s) =>
            s._tag === "Done"
              ? `saved ${s.value} as ${s.result}`
              : s._tag === "Failed"
                ? `failed: ${s.error.title}`
                : `${s._tag} ${s.value}`,
          ),
        ),
      )
    }),
  )
  return { runs, form, Form, interrupted: () => interrupted }
}

it.live(
  "with run: the work runs on the current value once per click and shows its outcome",
  () =>
    Effect.gen(function* () {
      const { runs, Form } = setup()
      const container = document.createElement("div")
      yield* render(Form(), container)
      const status = container.querySelector("p")!
      input(container.querySelector("input"), "note")
      expect(status.textContent).toBe("Idle note")
      click(container.querySelector("button"))
      click(container.querySelector("button"))
      yield* Effect.sleep(1)
      expect(runs.map((run) => run.title)).toEqual(["note"])
      expect(status.textContent).toBe("Running note")
      yield* Deferred.succeed(runs[0]!.done, 4)
      yield* Effect.sleep(1)
      expect(status.textContent).toBe("saved note as 4")
      click(container.querySelector("button"))
      yield* Effect.sleep(1)
      yield* Deferred.fail(runs[1]!.done, new Rejected({ title: "note" }))
      yield* Effect.sleep(1)
      expect(status.textContent).toBe("failed: note")
      click(container.querySelector("#reset"))
      expect(status.textContent).toBe("Idle note")
    }).pipe(Effect.scoped),
)

it("with run: edits and run are ignored while Running; an edit after Done goes back to Idle", () => {
  const { form } = setup()
  const states = (events: ReadonlyArray<unknown>) =>
    Effect.runSync(
      Effect.map(simulate(form as never, events as never), (result) =>
        (result.states as ReadonlyArray<{ _tag: string; value: string }>).map(
          (s) => `${s._tag} ${s.value}`,
        ),
      ),
    )
  expect(
    states([
      form.events.Typed({ title: "a" }),
      form.run,
      form.events.Typed({ title: "b" }),
      form.run,
    ]),
  ).toEqual(["Idle ", "Idle a", "Running a"])
  expect(
    states([
      form.events.Typed({ title: "a" }),
      form.run,
      { _tag: "Succeeded", result: 1 },
      form.events.Typed({ title: "b" }),
    ]),
  ).toEqual(["Idle ", "Idle a", "Running a", "Done a", "Idle b"])
})

it.live("removing the component interrupts the work", () =>
  Effect.gen(function* () {
    const { runs, Form, interrupted } = setup()
    const container = document.createElement("div")
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* render(Form(), container)
        click(container.querySelector("button"))
        yield* Effect.sleep(1)
        expect(runs).toHaveLength(1)
      }),
    )
    expect(interrupted()).toBe(1)
  }),
)

it("types: events are declared, reserved names are refused, a machine without run has no run", () => {
  const signOut = valueMachine({
    value: Schema.Void,
    initial: undefined,
    run: () => Effect.succeed("bye"),
  })
  expect(signOut.run).toMatchObject({ _tag: "Run" })
  // @ts-expect-error: Typed takes a title string
  setup().form.events.Typed({ title: 1 })
  // @ts-expect-error: a value machine without run has no run event
  void open.run
  valueMachine({
    value: Schema.Number,
    initial: 0,
    // @ts-expect-error: Run is the machine's own event
    events: { Run: {} },
  })
})
