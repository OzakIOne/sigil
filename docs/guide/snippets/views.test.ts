import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { expect } from "vitest"
import {
  component,
  For,
  h,
  render,
  renderUnsafe,
  Show,
  type View,
} from "sigil/dom"
import { useMachine } from "sigil/machine"

const CounterState = State({ Counting: { count: Schema.Number } })
const CounterEvent = Event({ Increment: {} })
const counter = Machine.make({
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0 }),
}).on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
  CounterState.Counting({ count: state.count + 1 }),
)

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.count)
    return h.button(
      {
        class: () => (count() > 2 ? "hot" : "cold"),
        onClick: () => handle.send(CounterEvent.Increment),
      },
      "clicked ",
      count,
      " times",
    )
  }),
)

it.effect("the h builder, reactive props and text", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Counter(), container)
    const button = container.querySelector("button")!
    button.click()
    button.click()
    button.click()

    expect(button.textContent).toBe("clicked 3 times")
    expect(button.className).toBe("hot")
  }).pipe(Effect.scoped),
)

it("children are typed by the HTML content model", () => {
  const Item = component((props: { readonly label: string }) =>
    h.li(props.label),
  )

  const list: View<"ul"> = h.ul(Item({ label: "a" }), h.li("b"))
  // @ts-expect-error a list holds only `li`
  h.ul(h.div("c"))
  // @ts-expect-error `input` has no children
  h.input({ type: "text" }, "d")

  const container = document.createElement("div")
  renderUnsafe(list, container)
  expect(container.querySelector("ul")!.outerHTML).toBe(
    "<ul><li>a</li><li>b</li></ul>",
  )
})

const Todo = Schema.Struct({ id: Schema.Number, title: Schema.String })
const TodosState = State({ Shown: { todos: Schema.Array(Todo) } })
const TodosEvent = Event({ Reverse: {}, Clear: {} })
const todoList = Machine.make({
  state: TodosState,
  event: TodosEvent,
  initial: TodosState.Shown({
    todos: [
      { id: 1, title: "write" },
      { id: 2, title: "ship" },
    ],
  }),
})
  .on(TodosState.Shown, TodosEvent.Reverse, ({ state }) =>
    TodosState.Shown({ todos: [...state.todos].reverse() }),
  )
  .on(TodosState.Shown, TodosEvent.Clear, () => TodosState.Shown({ todos: [] }))

it.effect("Show switches branches, For keeps rows by key", () =>
  Effect.gen(function* () {
    const list = yield* useMachine(todoList)
    const todos = list.project((state) => state.todos)
    const container = document.createElement("div")

    yield* render(
      Show({
        when: () => todos().length > 0,
        fallback: h.p("nothing to do"),
        children: h.ul(
          For({
            each: todos,
            key: (todo) => todo.id,
            children: (todo) => h.li(todo.title),
          }),
        ),
      }),
      container,
    )
    const ship = container.querySelectorAll("li")[1]
    list.send(TodosEvent.Reverse)

    expect(container.querySelector("li")).toBe(ship)
    list.send(TodosEvent.Clear)
    expect(container.textContent).toBe("nothing to do")
  }).pipe(Effect.scoped),
)
