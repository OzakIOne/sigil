import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Event, Machine, simulate, State } from "effect-machine"
import { expect } from "vitest"
import { component, render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { useMachine, valueMachine, withComputed } from "sigil/machine"
import { Replay } from "sigil/replay"
import { watch } from "sigil/signal"
import {
  type ModelContext,
  type ModelContextTool,
  type ToolResult,
  WebMcp,
} from "sigil/webmcp"

const input = (el: Element | null, value: string) => {
  ;(el as HTMLInputElement).value = value
  el!.dispatchEvent(new InputEvent("input", { bubbles: true }))
}

const nameField = valueMachine({
  schema: Schema.String,
  initial: "",
  events: { Typed: { name: Schema.String } },
  on: { Typed: (_, { name }) => name },
  computed: {
    canSubmit: (name) => name.trim().length > 0,
    letters: (name) => name.length,
  },
})

/** Each rerun of a binding that reads `canSubmit`. */
let canSubmitReads = 0

const NameField = component(() =>
  Effect.gen(function* () {
    const field = yield* useMachine(nameField, { name: "name" })
    return (
      <form>
        <input
          value={field.value}
          onInput={(event) =>
            field.send.Typed({
              name: (event.target as HTMLInputElement).value,
            })
          }
        />
        <button
          disabled={() => {
            canSubmitReads++
            return !field.computed.canSubmit()
          }}
        >
          Save
        </button>
        <output>{() => String(field.computed.letters())}</output>
      </form>
    )
  }),
)

const mount = <C extends Parameters<typeof render>[0]>(view: C) => {
  const container = document.createElement("div")
  return Effect.as(render(view, container), container)
}

it.effect(
  "a value machine's computed values are accessors in the DOM, notified only when they change",
  () =>
    Effect.gen(function* () {
      canSubmitReads = 0
      const container = yield* mount(NameField())
      const button = container.querySelector("button")!
      const field = container.querySelector("input")
      expect(button.disabled).toBe(true)
      expect(container.querySelector("output")!.textContent).toBe("0")
      input(field, "A")
      expect(button.disabled).toBe(false)
      expect(container.querySelector("output")!.textContent).toBe("1")
      const reads = canSubmitReads
      // `letters` changes, `canSubmit` does not: its binding does not rerun.
      input(field, "Ada")
      expect(container.querySelector("output")!.textContent).toBe("3")
      expect(canSubmitReads).toBe(reads)
      input(field, "  ")
      expect(button.disabled).toBe(true)
    }).pipe(Effect.scoped),
)

const LampState = State({ Off: {}, On: { level: Schema.Number } })
const LampEvent = Event({ Switch: {}, Dim: { level: Schema.Number } })
const lamp = withComputed(
  Machine.make({
    state: LampState,
    event: LampEvent,
    initial: LampState.Off,
  })
    .on(LampState.Off, LampEvent.Switch, () => LampState.On({ level: 10 }))
    .on(LampState.On, LampEvent.Switch, () => LampState.Off)
    .on(LampState.On, LampEvent.Dim, ({ event }) =>
      LampState.On({ level: event.level }),
    ),
  {
    lit: (state) => state._tag === "On",
    level: (state) => (state._tag === "On" ? state.level : 0),
  },
)

const Lamp = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(lamp, { name: "lamp" })
    return (
      <div>
        <button id="switch" onClick={() => handle.send.Switch()}>
          {() => (handle.computed.lit() ? "on" : "off")}
        </button>
        <button id="dim" onClick={() => handle.send.Dim({ level: 3 })}>
          {() => String(handle.computed.level())}
        </button>
      </div>
    )
  }),
)

it.effect(
  "withComputed declares computed values on a Machine.make machine",
  () =>
    Effect.gen(function* () {
      const container = yield* mount(Lamp())
      const text = (id: string) => container.querySelector(id)!.textContent
      expect([text("#switch"), text("#dim")]).toEqual(["off", "0"])
      container.querySelector<HTMLElement>("#switch")!.click()
      expect([text("#switch"), text("#dim")]).toEqual(["on", "10"])
      container.querySelector<HTMLElement>("#dim")!.click()
      expect([text("#switch"), text("#dim")]).toEqual(["on", "3"])
      // The wrapped machine is still the machine: effect-machine's tools take it.
      const run = yield* simulate(lamp, [LampEvent.Switch])
      expect(run.finalState._tag).toBe("On")
    }).pipe(Effect.scoped),
)

it.effect("a computed accessor read before any view notifies like select", () =>
  Effect.gen(function* () {
    const handle = yield* useMachine(nameField)
    const seen: Array<boolean> = []
    watch(() => {
      seen.push(handle.computed.canSubmit())
    })
    handle.send.Typed({ name: "a" })
    handle.send.Typed({ name: "ab" })
    handle.send.Typed({ name: "" })
    expect(seen).toEqual([false, true, false])
  }).pipe(Effect.scoped),
)

const detailOf = (entry: { readonly detail: unknown }) =>
  entry.detail as { readonly [key: string]: unknown }

it.effect(
  "the event log records computed values next to each state; the replay shows them",
  () =>
    Effect.gen(function* () {
      const container = yield* mount(Lamp())
      const log = yield* EventLog
      const replay = yield* Replay
      const text = (id: string) => container.querySelector(id)!.textContent
      container.querySelector<HTMLElement>("#switch")!.click()
      container.querySelector<HTMLElement>("#dim")!.click()
      const entries = log
        .entries()
        .filter((entry) => entry.name === "lamp")
        .map(detailOf)
      expect(
        entries.map((detail) => [detail["state"], detail["computed"]]),
      ).toEqual([
        [{ _tag: "Off" }, { lit: false, level: 0 }],
        [
          { _tag: "On", level: 10 },
          { lit: true, level: 10 },
        ],
        [
          { _tag: "On", level: 3 },
          { lit: true, level: 3 },
        ],
      ])
      const first = log.entries().find((entry) => entry.kind === "transition")!
      yield* replay.goTo(first.seq)
      expect([text("#switch"), text("#dim")]).toEqual(["on", "10"])
      // The session exports what the log recorded, computed values included.
      expect(
        replay
          .session()
          .entries.filter((entry) => entry.kind === "transition")
          .map((entry) => detailOf(entry)["computed"]),
      ).toEqual([
        { lit: true, level: 10 },
        { lit: true, level: 3 },
      ])
      yield* replay.resume
      expect(text("#dim")).toBe("3")
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.fresh(Replay.layer).pipe(Layer.provideMerge(EventLog.layer())),
      ),
    ),
)

const Plain = component(() =>
  Effect.gen(function* () {
    const flag = yield* useMachine(
      valueMachine({
        schema: Schema.Boolean,
        initial: false,
        events: { Toggle: {} },
        on: { Toggle: (on) => !on },
      }),
      { name: "plain" },
    )
    return <p>{() => String(flag.value())}</p>
  }),
)

/** A `document.modelContext` that keeps the registered tools; a call crosses as JSON. */
const fakeModelContext = () => {
  const tools = new Map<string, ModelContextTool>()
  const modelContext: ModelContext = {
    registerTool: (tool, options) => {
      tools.set(tool.name, tool)
      options?.signal?.addEventListener("abort", () => tools.delete(tool.name))
      return Promise.resolve(undefined)
    },
  }
  const call = (
    name: string,
    input: { readonly [key: string]: unknown } = {},
  ) =>
    Effect.promise(() => tools.get(name)!.execute(input)).pipe(
      Effect.map((result) => JSON.parse(JSON.stringify(result)) as ToolResult),
    )
  return { modelContext, call }
}

it.effect(
  "the WebMCP state tool, and an event tool's answer, carry the computed values",
  () => {
    const fake = fakeModelContext()
    return Effect.gen(function* () {
      const container = yield* mount(Lamp())
      expect((yield* fake.call("lamp.state")).structuredContent).toEqual({
        state: { _tag: "Off" },
        computed: { lit: false, level: 0 },
      })
      expect((yield* fake.call("lamp.Switch")).structuredContent).toEqual({
        state: { _tag: "On", level: 10 },
        computed: { lit: true, level: 10 },
      })
      expect(container.querySelector("#switch")!.textContent).toBe("on")
      // A machine without computed values answers with its state alone.
      yield* mount(Plain())
      expect((yield* fake.call("plain.state")).structuredContent).toEqual({
        state: { _tag: "Idle", value: false },
      })
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.succeed(WebMcp, WebMcp.make(fake.modelContext))),
    )
  },
)
