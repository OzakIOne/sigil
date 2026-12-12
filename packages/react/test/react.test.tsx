/** @jsxImportSource react */
import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { StrictMode, act, useEffect, useState } from "react"
import { type Root, createRoot } from "react-dom/client"
import { afterEach, expect } from "vitest"
import { type ActorRef, Event, Machine, State } from "effect-machine"
import { Dialog } from "@sigil/kit"
import { normalizeProps, useMachine, useSignal } from "@sigil/react"
import { useMachine as useSigilMachine } from "sigil/machine"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const roots: Array<Root> = []
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  document.body.innerHTML = ""
})

const mount = (node: React.ReactNode) => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => root.render(<StrictMode>{node}</StrictMode>))
  return { container, root }
}

const CountState = State({ Counting: { n: Schema.Number } })
const CountEvent = Event({ Increment: {} })
const countMachine = Machine.make({
  state: CountState,
  event: CountEvent,
  initial: CountState.Counting({ n: 0 }),
}).on(CountState.Counting, CountEvent.Increment, ({ state }) =>
  CountState.Counting({ n: state.n + 1 }),
)

const DialogDemo = (props: {
  readonly input: Dialog.DialogInput
  readonly open?: boolean
  readonly onActor?: (
    actor: ActorRef<Dialog.DialogState, Dialog.DialogEvent>,
  ) => void
}) => {
  const [dialog] = useState(() => Dialog.setup(props.input))
  const handle = useMachine(Dialog.machine, dialog)
  props.onActor?.(handle.actor)
  const { open } = props
  const { send } = handle
  useEffect(() => {
    if (open !== undefined) send(Dialog.follow(open))
  }, [open, send])
  const api = Dialog.connect(handle, dialog)
  return (
    <div>
      <button {...normalizeProps(api.trigger())}>Open</button>
      <div {...normalizeProps(api.content())}>
        <h2 {...normalizeProps(api.title())}>Title</h2>
        <button {...normalizeProps(api.closeTrigger())}>x</button>
      </div>
      <p id="outside">outside</p>
    </div>
  )
}

it.live(
  "useSignal re-renders when a sigil machine's selected value changes",
  () =>
    Effect.gen(function* () {
      const counter = yield* useSigilMachine(countMachine)
      const count = counter.select((s) => s.n)
      const Counter = () => <output>{useSignal(count)}</output>
      const { container } = mount(<Counter />)
      expect(container.textContent).toBe("0")
      act(() => {
        counter.send(CountEvent.Increment)
        counter.send(CountEvent.Increment)
      })
      expect(container.textContent).toBe("2")
    }).pipe(Effect.scoped),
)

it.live(
  "a dialog opens, sets aria-expanded, closes on Escape and returns focus",
  () =>
    Effect.gen(function* () {
      const changes: Array<boolean> = []
      const { container } = mount(
        <DialogDemo input={{ onOpenChange: (open) => changes.push(open) }} />,
      )
      const trigger = container.querySelector<HTMLButtonElement>(
        "[data-part=trigger]",
      )!
      const content = container.querySelector<HTMLElement>(
        "[data-part=content]",
      )!
      expect(content.hidden).toBe(true)
      expect(trigger.getAttribute("aria-controls")).toBe(content.id)
      expect(content.getAttribute("tabindex")).toBe("-1")
      changes.length = 0
      act(() => trigger.click())
      expect(content.hidden).toBe(false)
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      yield* Effect.sleep(5)
      expect(document.activeElement).toBe(
        container.querySelector("[data-part=closeTrigger]"),
      )
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      })
      yield* Effect.sleep(5)
      expect(content.hidden).toBe(true)
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      expect(document.activeElement).toBe(trigger)
      expect(changes).toEqual([true, false])
    }),
)

it.live(
  "StrictMode restarts the machine once, and unmounting stops it and its listeners",
  () =>
    Effect.gen(function* () {
      const changes: Array<boolean> = []
      const actors = new Set<ActorRef<Dialog.DialogState, Dialog.DialogEvent>>()
      const { root } = mount(
        <DialogDemo
          input={{
            defaultOpen: true,
            onOpenChange: (open) => changes.push(open),
          }}
          onActor={(actor) => actors.add(actor)}
        />,
      )
      yield* Effect.sleep(5)
      expect(
        [...actors].map((actor) => actor.client.getLifecycle()._tag),
      ).toEqual(["Stopped", "Active"])
      // A defaultOpen dialog reports no change, and the first actor's stop reports nothing either.
      expect(changes).toEqual([])
      act(() => root.unmount())
      roots.length = 0
      yield* Effect.sleep(5)
      expect(changes).toEqual([])
      expect(
        [...actors].map((actor) => actor.client.getLifecycle()._tag),
      ).toEqual(["Stopped", "Stopped"])
      const settled = changes.length
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
      yield* Effect.sleep(5)
      expect(changes.length).toBe(settled)
    }),
)

it.live("a controlled dialog follows its prop", () =>
  Effect.sync(() => {
    const { container, root } = mount(<DialogDemo input={{}} open={false} />)
    const content = container.querySelector<HTMLElement>("[data-part=content]")!
    expect(content.hidden).toBe(true)
    act(() =>
      root.render(
        <StrictMode>
          <DialogDemo input={{}} open={true} />
        </StrictMode>,
      ),
    )
    expect(content.hidden).toBe(false)
    act(() =>
      root.render(
        <StrictMode>
          <DialogDemo input={{}} open={false} />
        </StrictMode>,
      ),
    )
    expect(content.hidden).toBe(true)
  }),
)
