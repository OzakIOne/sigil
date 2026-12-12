import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { expect } from "vitest"
import { component, For, h, render } from "sigil/dom"
import { useMachine } from "sigil/machine"
import {
  computed,
  onCleanup,
  owner,
  selector,
  untrack,
  watch,
} from "sigil/signal"

const CounterState = State({
  Counting: { count: Schema.Number, step: Schema.Number },
})
const CounterEvent = Event({
  Increment: {},
  SetStep: { step: Schema.Number },
})

const counter = Machine.make({
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0, step: 1 }),
})
  .on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
    CounterState.Counting.with(state, { count: state.count + state.step }),
  )
  .on(CounterState.Counting, CounterEvent.SetStep, ({ state, event }) =>
    CounterState.Counting.with(state, { step: event.step }),
  )

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.count)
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

it.effect("select notifies only when its value changes", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.count)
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
const TodosState = State({ Shown: { todos: Schema.Array(Todo) } })
const TodosEvent = Event({
  Toggle: { id: Schema.Number },
  Add: { todo: Todo },
})

const todos = Machine.make({
  state: TodosState,
  event: TodosEvent,
  initial: TodosState.Shown({
    todos: [
      { id: 1, title: "write", done: false },
      { id: 2, title: "ship", done: false },
    ],
  }),
})
  .on(TodosState.Shown, TodosEvent.Toggle, ({ state, event }) =>
    TodosState.Shown({
      todos: state.todos.map((todo) =>
        todo.id === event.id ? { ...todo, done: !todo.done } : todo,
      ),
    }),
  )
  .on(TodosState.Shown, TodosEvent.Add, ({ state, event }) =>
    TodosState.Shown({ todos: [event.todo, ...state.todos] }),
  )

let classRuns = 0

const TodoList = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project((state) => state.todos)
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
    const items = list.project((state) => state.todos)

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

    const count = handle.select((state) => state.count)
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
    const count = handle.select((state) => state.count)
    const step = handle.select((state) => state.step)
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
    const isSelected = selector(handle.select((state) => state.count))
    const runs = [0, 0, 0]
    owner(() => {
      for (const id of [0, 1, 2])
        watch(() => void (isSelected(id), runs[id]!++))
    })

    handle.send(CounterEvent.Increment)

    expect(runs).toEqual([2, 2, 1])
  }).pipe(Effect.scoped),
)
