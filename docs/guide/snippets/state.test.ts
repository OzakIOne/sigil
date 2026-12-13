import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { expect } from "vitest"
import { h, render } from "sigil/dom"
import { component, For } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { computed, onCleanup, selector, untrack, watch } from "sigil/signal"
import { owner } from "sigil/host"

const counter = valueMachine({
  name: "counter",
  schema: Schema.Struct({ count: Schema.Number, step: Schema.Number }),
  initial: { count: 0, step: 1 },
  events: { Increment: {}, SetStep: { step: Schema.Number } },
  on: {
    Increment: (value) => ({ ...value, count: value.count + value.step }),
    SetStep: (value, { step }) => ({ ...value, step }),
  },
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((value) => value.count)
    return h.button(
      { onClick: () => handle.send.Increment() },
      "clicked ",
      count,
      " times",
    )
  }),
)

it.effect("a machine holds the state, an event changes it", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Counter(), container)
    const button = container.querySelector("button")!
    button.click()
    button.click()

    expect(button.textContent).toBe("clicked 2 times")
  }).pipe(Effect.scoped),
)

const titleForm = valueMachine({
  name: "titleForm",
  schema: Schema.String,
  initial: "",
  events: { Typed: { title: Schema.String } },
  on: { Typed: (_, { title }) => title },
  task: {
    success: Schema.Number,
    run: ({ value }) => Effect.succeed(value.length).pipe(Effect.delay(10)),
  },
})

const TitleForm = component(() =>
  Effect.gen(function* () {
    const form = yield* useMachine(titleForm)
    return h.div(
      h.input({
        value: form.value,
        disabled: form.running,
        onInput: (event) =>
          form.send.Typed({ title: (event.target as HTMLInputElement).value }),
      }),
      h.button({ onClick: () => form.run() }, () =>
        form.running()
          ? "saving"
          : form.result() === undefined
            ? "save"
            : `saved ${form.result()} letters`,
      ),
    )
  }),
)

it.live("a value machine with run submits the current value once", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(TitleForm(), container)
    const input = container.querySelector("input")!
    const button = container.querySelector("button")!
    input.value = "groceries"
    input.dispatchEvent(new InputEvent("input", { bubbles: true }))
    button.click()
    button.click() // ignored while Running

    expect(button.textContent).toBe("saving")
    yield* Effect.sleep(20)
    expect(button.textContent).toBe("saved 9 letters")
  }).pipe(Effect.scoped),
)

it.effect("select notifies only when its value changes", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((value) => value.count)
    const seen: Array<number> = []
    owner(() => watch(() => seen.push(count())))

    handle.send.SetStep({ step: 5 }) // count is still 0
    handle.send.Increment()

    expect(seen).toEqual([0, 5])
  }).pipe(Effect.scoped),
)

const nameField = valueMachine({
  name: "nameField",
  schema: Schema.String,
  initial: "",
  events: { Typed: { name: Schema.String } },
  on: { Typed: (_, { name }) => name },
})

const NameField = component(() =>
  Effect.gen(function* () {
    const field = yield* useMachine(nameField)
    // Derived from the value: notified only when the answer changes.
    const canSubmit = field.select((name) => name.trim().length > 0)
    return h.form(
      h.input({
        value: field.value,
        onInput: (event) =>
          field.send.Typed({ name: (event.target as HTMLInputElement).value }),
      }),
      h.button({ disabled: () => !canSubmit() }, "Save"),
    )
  }),
)

it.effect("a value derived with select updates when its answer changes", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(NameField(), container)
    const button = container.querySelector("button")!
    expect(button.disabled).toBe(true)
    const field = container.querySelector("input")!
    field.value = "Ada"
    field.dispatchEvent(new InputEvent("input", { bubbles: true }))
    expect(button.disabled).toBe(false)
  }).pipe(Effect.scoped),
)

const Todo = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Boolean,
})
const todos = valueMachine({
  name: "todos",
  schema: Schema.Array(Todo),
  initial: [
    { id: 1, title: "write", done: false },
    { id: 2, title: "ship", done: false },
  ],
  events: { Toggle: { id: Schema.Number }, Add: { todo: Todo } },
  on: {
    Toggle: (list, { id }) =>
      list.map((todo) =>
        todo.id === id ? { ...todo, done: !todo.done } : todo,
      ),
    Add: (list, { todo }) => [todo, ...list],
  },
})

let classRuns = 0

const TodoList = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project()
    return h.ul(
      For({
        each: items,
        children: (todo) =>
          h.li(
            {
              class: () => (classRuns++, todo.done ? "done" : "open"),
              onClick: () => list.send.Toggle({ id: todo.id }),
            },
            todo.title,
          ),
      }),
    )
  }),
)

it.effect("a projection updates the property that changed", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(TodoList(), container)
    const [write, ship] = container.querySelectorAll("li")
    classRuns = 0

    ship!.click()

    expect(ship!.className).toBe("done")
    expect(classRuns).toBe(1) // only row 2's class binding ran
    expect(write!.className).toBe("open")
  }).pipe(Effect.scoped),
)

it.effect("a projection is read-only", () =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project()

    expect(() => {
      ;(items()[0] as { done: boolean }).done = true
    }).toThrow(/read-only/)
    list.send.Toggle({ id: 1 })
    expect(items()[0]!.done).toBe(true)
  }).pipe(Effect.scoped),
)

it.effect("computed derives, watch reacts, owners clean up", () =>
  Effect.gen(function* () {
    const log: Array<string> = []
    const handle = yield* useMachine(counter)

    const count = handle.select((value) => value.count)
    const double = computed(() => count() * 2)
    const dispose = owner((dispose) => {
      watch(() => {
        const value = double()
        log.push(`double is ${value}`)
        onCleanup(() => log.push(`left ${value}`))
      })
      return dispose
    })

    handle.send.Increment()
    dispose()
    handle.send.Increment()

    expect(log).toEqual(["double is 0", "left 0", "double is 2", "left 2"])
  }).pipe(Effect.scoped),
)

it.effect("untrack reads without subscribing", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((value) => value.count)
    const step = handle.select((value) => value.step)
    let runs = 0
    owner(() =>
      watch(() => {
        count()
        untrack(step)
        runs++
      }),
    )

    handle.send.SetStep({ step: 2 })

    expect(runs).toBe(1)
  }).pipe(Effect.scoped),
)

it.effect("selector notifies only the keys whose answer changed", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const isSelected = selector(handle.select((value) => value.count))
    const runs = [0, 0, 0]
    owner(() => {
      for (const id of [0, 1, 2])
        watch(() => void (isSelected(id), runs[id]!++))
    })

    handle.send.Increment()

    expect(runs).toEqual([2, 2, 1])
  }).pipe(Effect.scoped),
)
