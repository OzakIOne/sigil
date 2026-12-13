import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Event } from "effect-machine"
import { expect } from "vitest"
import { component, For, h, render } from "sigil/dom"
import { taskMachine, useMachine, valueMachine } from "sigil/machine"
import {
  computed,
  onCleanup,
  owner,
  selector,
  untrack,
  watch,
} from "sigil/signal"

const CounterEvent = Event({
  Increment: {},
  SetStep: { step: Schema.Number },
})

const counter = valueMachine({
  value: Schema.Struct({ count: Schema.Number, step: Schema.Number }),
  initial: { count: 0, step: 1 },
  event: CounterEvent,
  update: (value, event) =>
    event._tag === "Increment"
      ? { ...value, count: value.count + value.step }
      : { ...value, step: event.step },
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.value.count)
    return h.button(
      { onClick: () => handle.send(CounterEvent.Increment) },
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

const save = taskMachine({
  input: Schema.String,
  success: Schema.Number,
  run: (title: string) => Effect.succeed(title.length).pipe(Effect.delay(10)),
})

const SaveButton = component(() =>
  Effect.gen(function* () {
    const saving = yield* useMachine(save)
    return h.button(
      {
        disabled: saving.select((state) => state._tag === "Running"),
        onClick: () => saving.send(save.run("groceries")),
      },
      saving.select((state) =>
        state._tag === "Done" ? `saved ${state.value} letters` : state._tag,
      ),
    )
  }),
)

it.live("a task machine runs once per click and keeps the result", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(SaveButton(), container)
    const button = container.querySelector("button")!
    button.click()
    button.click() // ignored: Running has no Run transition

    expect(button.textContent).toBe("Running")
    yield* Effect.sleep(20)
    expect(button.textContent).toBe("saved 9 letters")
  }).pipe(Effect.scoped),
)

it.effect("select notifies only when its value changes", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.value.count)
    const seen: Array<number> = []
    owner(() => watch(() => seen.push(count())))

    handle.send(CounterEvent.SetStep({ step: 5 })) // count is still 0
    handle.send(CounterEvent.Increment)

    expect(seen).toEqual([0, 5])
  }).pipe(Effect.scoped),
)

const Todo = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Boolean,
})
const TodosEvent = Event({
  Toggle: { id: Schema.Number },
  Add: { todo: Todo },
})

const todos = valueMachine({
  value: Schema.Array(Todo),
  initial: [
    { id: 1, title: "write", done: false },
    { id: 2, title: "ship", done: false },
  ],
  event: TodosEvent,
  update: (list, event) =>
    event._tag === "Toggle"
      ? list.map((todo) =>
          todo.id === event.id ? { ...todo, done: !todo.done } : todo,
        )
      : [event.todo, ...list],
})

let classRuns = 0

const TodoList = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project((state) => state.value)
    return h.ul(
      For({
        each: items,
        key: (todo) => todo.id,
        children: (todo) =>
          h.li(
            {
              class: () => (classRuns++, todo.done ? "done" : "open"),
              onClick: () => list.send(TodosEvent.Toggle({ id: todo.id })),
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
    const items = list.project((state) => state.value)

    expect(() => {
      ;(items()[0] as { done: boolean }).done = true
    }).toThrow(/read-only/)
    list.send(TodosEvent.Toggle({ id: 1 }))
    expect(items()[0]!.done).toBe(true)
  }).pipe(Effect.scoped),
)

it.effect("computed derives, watch reacts, owners clean up", () =>
  Effect.gen(function* () {
    const log: Array<string> = []
    const handle = yield* useMachine(counter)

    const count = handle.select((state) => state.value.count)
    const double = computed(() => count() * 2)
    const dispose = owner((dispose) => {
      watch(() => {
        const value = double()
        log.push(`double is ${value}`)
        onCleanup(() => log.push(`left ${value}`))
      })
      return dispose
    })

    handle.send(CounterEvent.Increment)
    dispose()
    handle.send(CounterEvent.Increment)

    expect(log).toEqual(["double is 0", "left 0", "double is 2", "left 2"])
  }).pipe(Effect.scoped),
)

it.effect("untrack reads without subscribing", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.value.count)
    const step = handle.select((state) => state.value.step)
    let runs = 0
    owner(() =>
      watch(() => {
        count()
        untrack(step)
        runs++
      }),
    )

    handle.send(CounterEvent.SetStep({ step: 2 }))

    expect(runs).toBe(1)
  }).pipe(Effect.scoped),
)

it.effect("selector notifies only the keys whose answer changed", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const isSelected = selector(handle.select((state) => state.value.count))
    const runs = [0, 0, 0]
    owner(() => {
      for (const id of [0, 1, 2])
        watch(() => void (isSelected(id), runs[id]!++))
    })

    handle.send(CounterEvent.Increment)

    expect(runs).toEqual([2, 2, 1])
  }).pipe(Effect.scoped),
)
