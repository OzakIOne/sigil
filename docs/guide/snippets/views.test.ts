import { it } from "@effect/vitest"
import { Context, Effect, Schema } from "effect"
import { expect } from "vitest"
import { h, render, renderUnsafe } from "sigil/dom"
import {
  component,
  For,
  Match,
  type Members,
  members,
  Show,
  type View,
} from "sigil/render"
import { Event, Machine, State, useMachine, valueMachine } from "sigil/machine"

const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  on: { Increment: (count) => count + 1 },
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.value
    return h.button(
      {
        class: () => (count() > 2 ? "hot" : "cold"),
        onClick: () => handle.send.Increment(),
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

const Avatar = component(
  { tag: "Avatar", inside: "AvatarGroup" },
  (props: { readonly name: string }) => h.span(props.name),
)

const AvatarGroup = component(
  { tag: "AvatarGroup" },
  (props: { readonly children: Members<"AvatarGroup"> }) =>
    h.div({ class: "avatars" }, members("AvatarGroup", props.children)),
)

it.effect("a compound component takes only its members", () =>
  Effect.gen(function* () {
    const group = AvatarGroup({
      children: [Avatar({ name: "Ada" }), Avatar({ name: "Bo" })],
    })
    // @ts-expect-error an `AvatarGroup` holds only its `Avatar`s
    AvatarGroup({ children: h.div("Ada") })
    // @ts-expect-error an `Avatar` fits only inside an `AvatarGroup`
    h.div(Avatar({ name: "Ada" }))

    const container = document.createElement("div")
    yield* render(group, container)
    expect(container.querySelector(".avatars")!.textContent).toBe("AdaBo")
  }).pipe(Effect.scoped),
)

const selection = valueMachine({
  name: "selection",
  schema: Schema.String,
  initial: "a",
  events: { Select: { value: Schema.String } },
  on: { Select: (_, { value }) => value },
})

class TabsContext extends Context.Service<
  TabsContext,
  {
    readonly selected: () => string
    readonly select: (value: string) => void
  }
>()("app/TabsContext") {}

const Tabs = component(
  { tag: "Tabs" },
  (props: { readonly children: Members<"Tabs", "Tab", never, TabsContext> }) =>
    Effect.gen(function* () {
      const handle = yield* useMachine(selection)
      return h.div(
        { role: "tablist" },
        members(
          "Tabs",
          props.children,
          Context.make(TabsContext, {
            selected: handle.value,
            select: (value) => handle.send.Select({ value }),
          }),
        ),
      )
    }),
)

const Tab = component(
  { tag: "Tab", inside: "Tabs" },
  (props: { readonly value: string }) =>
    Effect.gen(function* () {
      const tabs = yield* TabsContext
      return h.button(
        {
          "aria-selected": () => String(tabs.selected() === props.value),
          onClick: () => tabs.select(props.value),
        },
        props.value,
      )
    }),
)

it.effect("a parent provides a service to its members", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(
      Tabs({ children: [Tab({ value: "a" }), Tab({ value: "b" })] }),
      container,
    )

    const [a, b] = container.querySelectorAll("button")
    b!.click()
    expect(a!.getAttribute("aria-selected")).toBe("false")
    expect(b!.getAttribute("aria-selected")).toBe("true")
  }).pipe(Effect.scoped),
)

it("a member that reads it fits only in a parent that provides it", () => {
  const Plain = component(
    { tag: "Tabs" },
    (props: { readonly children: Members<"Tabs"> }) =>
      h.div(members("Tabs", props.children)),
  )
  // @ts-expect-error `Plain` does not provide `TabsContext`
  Plain({ children: Tab({ value: "a" }) })
})

const Todo = Schema.Struct({ id: Schema.Number, title: Schema.String })
const todoList = valueMachine({
  name: "todoList",
  schema: Schema.Array(Todo),
  initial: [
    { id: 1, title: "write" },
    { id: 2, title: "ship" },
  ],
  events: { Reverse: {}, Clear: {} },
  on: {
    Reverse: (todos) => [...todos].reverse(),
    Clear: () => [],
  },
})

it.effect("Show switches branches, For keeps rows by key", () =>
  Effect.gen(function* () {
    const list = yield* useMachine(todoList)
    const todos = list.project()
    const container = document.createElement("div")

    yield* render(
      Show({
        when: () => todos().length > 0,
        fallback: h.p("nothing to do"),
        children: h.ul(
          For({
            each: todos,
            children: (todo) => h.li(todo.title),
          }),
        ),
      }),
      container,
    )
    const ship = container.querySelectorAll("li")[1]
    list.send.Reverse()

    expect(container.querySelector("li")).toBe(ship)
    list.send.Clear()
    expect(container.textContent).toBe("nothing to do")
  }).pipe(Effect.scoped),
)

const FeedState = State({
  Offline: {},
  Live: {},
  Retrying: { attempt: Schema.Number },
})
const FeedEvent = Event({ Connect: {}, Fail: {} })
const feed = Machine.make({
  name: "feed",
  state: FeedState,
  event: FeedEvent,
  initial: FeedState.Offline,
})
  .on(FeedState.Offline, FeedEvent.Connect, () => FeedState.Live)
  .on([FeedState.Live, FeedState.Retrying], FeedEvent.Fail, ({ state }) =>
    FeedState.Retrying({
      attempt: state._tag === "Retrying" ? state.attempt + 1 : 1,
    }),
  )

it.effect("Match builds the case of the state's tag", () =>
  Effect.gen(function* () {
    const connection = yield* useMachine(feed)
    const container = document.createElement("div")

    yield* render(
      h.p(
        Match(connection, {
          Offline: () => "offline",
          Live: () => h.strong("live"),
          Retrying: (state) => h.span("retry ", () => `${state().attempt}`),
        }),
      ),
      container,
    )
    expect(container.textContent).toBe("offline")
    connection.send.Connect()
    connection.send.Fail()
    const span = container.querySelector("span")
    connection.send.Fail()
    expect(container.textContent).toBe("retry 2")
    expect(container.querySelector("span")).toBe(span)
  }).pipe(Effect.scoped),
)
