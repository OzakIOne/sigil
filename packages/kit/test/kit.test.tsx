import { it } from "@effect/vitest"
import { Effect, Exit, Schema, Scope } from "effect"
import { Event, Machine, simulate, State } from "effect-machine"
import { afterEach, expect } from "vitest"
import { Dialog, Tabs } from "@sigil/kit"
import { component, render, type ServiceFreeChild } from "sigil/dom"
import { Elements, makeElements, useMachine } from "sigil/machine"
import { watch } from "sigil/signal"

const disposers: Array<() => void> = []
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.innerHTML = ""
})

const mount = (child: ServiceFreeChild) => {
  const container = document.createElement("div")
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  Effect.runSync(render(child, container).pipe(Scope.provide(scope)))
  disposers.push(() => Effect.runFork(Scope.close(scope, Exit.void)))
  return container
}

const DialogDemo = component(
  (props: {
    readonly input: () => Dialog.DialogInput
    readonly open?: () => boolean
  }) =>
    Effect.gen(function* () {
      const dialog = Dialog.setup(props.input)
      const handle = yield* useMachine(Dialog.machine, dialog)
      const open = props.open
      if (open !== undefined) watch(() => handle.send(Dialog.follow(open())))
      const api = Dialog.connect(handle, dialog)
      return (
        <div>
          <button bind={api.trigger}>Open</button>
          <div bind={api.content}>
            <h2 bind={api.title}>Title</h2>
            <button bind={api.closeTrigger}>x</button>
          </div>
          <p id="outside">outside</p>
        </div>
      )
    }),
)

it.live(
  "a dialog opens, wires ARIA, moves focus in, and Escape returns focus to the trigger",
  () =>
    Effect.gen(function* () {
      const changes: Array<boolean> = []
      const container = mount(() => (
        <DialogDemo
          input={() => ({ onOpenChange: (open) => changes.push(open) })}
        />
      ))
      const trigger = container.querySelector<HTMLButtonElement>(
        "[data-part=trigger]",
      )!
      const content = container.querySelector<HTMLElement>(
        "[data-part=content]",
      )!
      expect(content.hidden).toBe(true)
      expect(trigger.getAttribute("aria-controls")).toBe(content.id)
      trigger.click()
      expect(content.hidden).toBe(false)
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      expect(content.getAttribute("aria-labelledby")).toBe(
        container.querySelector("h2")!.id,
      )
      yield* Effect.sleep(5)
      expect(document.activeElement).toBe(
        container.querySelector("[data-part=closeTrigger]"),
      )
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      yield* Effect.sleep(5)
      expect(content.hidden).toBe(true)
      expect(document.activeElement).toBe(trigger)
      expect(changes).toEqual([true, false])
    }),
)

it.live(
  "a pointer down outside dismisses, and the listener is gone once closed",
  () =>
    Effect.gen(function* () {
      const changes: Array<boolean> = []
      const container = mount(() => (
        <DialogDemo
          input={() => ({
            defaultOpen: true,
            onOpenChange: (open) => changes.push(open),
          })}
        />
      ))
      const content = container.querySelector<HTMLElement>(
        "[data-part=content]",
      )!
      expect(content.hidden).toBe(false)
      container
        .querySelector("#outside")!
        .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
      yield* Effect.sleep(5)
      expect(content.hidden).toBe(true)
      container
        .querySelector("#outside")!
        .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
      yield* Effect.sleep(5)
      expect(changes).toEqual([false])
    }),
)

/** The owner of a controlled dialog: its `open` is this machine's state. */
const ToggleState = State({ Shown: { open: Schema.Boolean } })
const ToggleEvent = Event({ Set: { open: Schema.Boolean } })
const toggle = Machine.make({
  state: ToggleState,
  event: ToggleEvent,
  initial: ToggleState.Shown({ open: false }),
}).on(ToggleState.Shown, ToggleEvent.Set, ({ event }) =>
  ToggleState.Shown({ open: event.open }),
)

it.live("a controlled dialog follows its prop", () =>
  Effect.sync(() => {
    let setOpen!: (open: boolean) => void
    const Owner = component(() =>
      Effect.gen(function* () {
        const owner = yield* useMachine(toggle)
        setOpen = (open) => owner.send(ToggleEvent.Set({ open }))
        return (
          <DialogDemo input={() => ({})} open={owner.select((s) => s.open)} />
        )
      }),
    )
    const container = mount(() => <Owner />)
    const content = container.querySelector<HTMLElement>("[data-part=content]")!
    setOpen(true)
    expect(content.hidden).toBe(false)
    setOpen(false)
    expect(content.hidden).toBe(true)
  }),
)

it.live("tabs select with arrow keys and keep one tab in the tab order", () =>
  Effect.gen(function* () {
    const values = ["one", "two", "three"] as const
    const TabsDemo = component(() =>
      Effect.gen(function* () {
        const api = Tabs.connect(
          yield* useMachine(Tabs.machine, Tabs.setup({ values })),
        )
        return (
          <div bind={api.root}>
            <div bind={api.list}>
              {values.map((value) => (
                <button bind={api.trigger(value)}>{value}</button>
              ))}
            </div>
            {values.map((value) => (
              <section bind={api.content(value)}>{`panel ${value}`}</section>
            ))}
          </div>
        )
      }),
    )
    const container = mount(TabsDemo())
    const tabs = Array.from(
      container.querySelectorAll<HTMLElement>("[role=tab]"),
    )
    expect(tabs.map((tab) => tab.getAttribute("tabindex"))).toEqual([
      "0",
      "-1",
      "-1",
    ])
    tabs[0]!.focus()
    tabs[0]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    )
    expect(tabs[2]!.getAttribute("aria-selected")).toBe("true")
    expect(document.activeElement).toBe(tabs[2])
    const panels = Array.from(
      container.querySelectorAll<HTMLElement>("[role=tabpanel]"),
    )
    expect(panels.map((panel) => panel.hidden)).toEqual([true, true, false])
    yield* Effect.void
  }),
)

it.effect("simulating tabs runs no user callback", () =>
  Effect.gen(function* () {
    const calls: Array<string> = []
    const setup = Tabs.setup({
      values: ["a", "b"],
      onValueChange: (value) => calls.push(value),
    })
    yield* simulate(Tabs.machine, [Tabs.TabsEvent.Select({ value: "b" })], {
      input: setup.input,
    }).pipe(
      Effect.provide(setup.provide),
      Effect.provideService(Elements, makeElements("tabs")),
    )
    expect(calls).toEqual([])
  }),
)

it.live("tabs report a new selection to onValueChange", () =>
  Effect.gen(function* () {
    const calls: Array<string> = []
    const values = ["one", "two"] as const
    const TabsDemo = component(() =>
      Effect.gen(function* () {
        const api = Tabs.connect(
          yield* useMachine(
            Tabs.machine,
            Tabs.setup({ values, onValueChange: (value) => calls.push(value) }),
          ),
        )
        return (
          <div bind={api.list}>
            {values.map((value) => (
              <button bind={api.trigger(value)}>{value}</button>
            ))}
          </div>
        )
      }),
    )
    const container = mount(TabsDemo())
    container.querySelectorAll<HTMLElement>("[role=tab]")[1]!.click()
    yield* Effect.sleep(5)
    expect(calls).toEqual(["two"])
  }),
)
