/** @jsxImportSource react */
import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import {
  Component,
  type ReactNode,
  StrictMode,
  act,
  useEffect,
  useRef,
  useState,
} from "react"
import { type Root, createRoot } from "react-dom/client"
import { afterEach, expect } from "vitest"
import { Dialog } from "@sigil/kit"
import { normalizeProps, useMachine, useSignal } from "@sigil/react"
import {
  Event,
  Machine,
  State,
  useMachine as useSigilMachine,
  valueMachine,
} from "sigil/machine"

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

const countMachine = valueMachine({
  name: "count",
  schema: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  on: { Increment: (n) => n + 1 },
})

const DialogDemo = (props: {
  readonly input: Dialog.DialogInput
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
}) => {
  const [dialog] = useState(() => Dialog.setup(props.input))
  const handle = useMachine(Dialog.machine, dialog)
  const api = Dialog.connect(handle, dialog)
  const { open, onOpenChange } = props
  // `send` keeps its identity, and `setOpen` sends through it.
  useEffect(() => {
    if (open !== undefined) api.setOpen(open)
  }, [open, handle.send])
  // The parent hears of a change by watching `api.open()`, not the first value.
  const isOpen = api.open()
  const seen = useRef(isOpen)
  useEffect(() => {
    if (seen.current === isOpen) return
    seen.current = isOpen
    onOpenChange?.(isOpen)
  }, [isOpen])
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
      const Counter = () => <output>{useSignal(counter.value)}</output>
      const { container } = mount(<Counter />)
      expect(container.textContent).toBe("0")
      act(() => {
        counter.send.Increment()
        counter.send.Increment()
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
        <DialogDemo input={{}} onOpenChange={(open) => changes.push(open)} />,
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

/** A machine whose actor's life is counted: its background work starts with it and ends when it stops. */
const lifeState = State({ Idle: {} })
const lifeEvent = Event({ Poke: {} })
const lives = (counts: { started: number; stopped: number }) =>
  Machine.make({
    name: "life",
    state: lifeState,
    event: lifeEvent,
    initial: lifeState.Idle,
  }).background(() =>
    Effect.acquireRelease(
      Effect.sync(() => counts.started++),
      () => Effect.sync(() => counts.stopped++),
    ).pipe(Effect.andThen(Effect.never)),
  )

it.live("StrictMode restarts the machine once, and unmounting stops it", () =>
  Effect.gen(function* () {
    const counts = { started: 0, stopped: 0 }
    const life = lives(counts)
    const Life = () => {
      useMachine(life)
      return <p>alive</p>
    }
    const { root } = mount(<Life />)
    yield* Effect.sleep(5)
    expect(counts).toEqual({ started: 2, stopped: 1 })
    act(() => root.unmount())
    roots.length = 0
    yield* Effect.sleep(5)
    expect(counts).toEqual({ started: 2, stopped: 2 })
  }),
)

class Boundary extends Component<{ readonly children: ReactNode }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? <p>failed</p> : this.props.children
  }
}

it.live("a render React throws away starts no actor", () =>
  Effect.gen(function* () {
    const counts = { started: 0, stopped: 0 }
    const life = lives(counts)
    // Every render throws after `useMachine`: React discards them and never commits the component.
    const Life = (): ReactNode => {
      useMachine(life)
      throw new Error("discarded")
    }
    const quiet = console.error
    console.error = () => {}
    const { root, container } = mount(
      <Boundary>
        <Life />
      </Boundary>,
    )
    console.error = quiet
    expect(container.textContent).toBe("failed")
    yield* Effect.sleep(5)
    act(() => root.unmount())
    roots.length = 0
    yield* Effect.sleep(5)
    expect(counts).toEqual({ started: 0, stopped: 0 })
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
