import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Event } from "effect-machine"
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
import { useMachine, valueMachine } from "sigil/machine"

const CounterEvent = Event({ Increment: {} })
const counter = valueMachine({
  value: Schema.Number,
  initial: 0,
  event: CounterEvent,
  update: (count) => count + 1,
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.value)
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
const TodosEvent = Event({ Reverse: {}, Clear: {} })
const todoList = valueMachine({
  value: Schema.Array(Todo),
  initial: [
    { id: 1, title: "write" },
    { id: 2, title: "ship" },
  ],
  event: TodosEvent,
  update: (todos, event) =>
    event._tag === "Reverse" ? [...todos].reverse() : [],
})

it.effect("Show switches branches, For keeps rows by key", () =>
  Effect.gen(function* () {
    const list = yield* useMachine(todoList)
    const todos = list.project((state) => state.value)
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
