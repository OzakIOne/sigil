import { assert, it } from "@effect/vitest"
import { Effect, Fiber, Schema } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { h, render } from "sigil/dom"
import { type Binding, component } from "sigil/render"
import {
  Actor,
  anatomy,
  Elements,
  Event,
  type Handle,
  Machine,
  simulate,
  State,
  useMachine,
} from "sigil/machine"

const TimerState = State({
  Idle: {},
  Running: { limitMs: Schema.Number },
})
const TimerEvent = Event({ Start: {}, Stop: {} })

const timer = Machine.make({
  name: "timer",
  state: TimerState,
  event: TimerEvent,
  initial: TimerState.Idle,
})
  .on(TimerState.Idle, TimerEvent.Start, () =>
    TimerState.Running({ limitMs: 500 }),
  )
  .on(TimerState.Running, TimerEvent.Stop, () => TimerState.Idle)
  .spawn(TimerState.Running, () =>
    Effect.gen(function* () {
      const elements = yield* Elements
      yield* Effect.logInfo(`ticking in #${elements.id("root")}`)
    }),
  )
  .timeout(TimerState.Running, {
    duration: (state) => state.limitMs,
    event: TimerEvent.Stop,
  })

it.effect("transition paths are checked without running any work", () =>
  Effect.gen(function* () {
    const result = yield* simulate(timer, [TimerEvent.Start, TimerEvent.Stop])
    assert.deepStrictEqual(
      result.states.map((state) => state._tag),
      ["Idle", "Running", "Idle"],
    )
  }),
)

it.effect("an actor runs the state's work and timeouts", () =>
  Effect.gen(function* () {
    // Owned by the test's Scope: closing it stops the actor.
    const actor = yield* Actor.make(timer)
    actor.send.Start()
    yield* TestClock.adjust(499)
    assert.isTrue(actor.matches("Running"))
    yield* TestClock.adjust(1)
    assert.isTrue(actor.matches("Idle"))
  }).pipe(Effect.scoped),
)

it.effect("until waits for a state the handle shows", () =>
  Effect.gen(function* () {
    const actor = yield* Actor.make(timer)
    actor.send.Start()
    // Succeeds with the first state shown that passes; interrupting it stops waiting.
    const stopped = yield* Effect.forkChild(
      actor.until((state) => state._tag === "Idle"),
    )
    yield* TestClock.adjust(500)
    assert.strictEqual((yield* Fiber.join(stopped))._tag, "Idle")
  }).pipe(Effect.scoped),
)

const Upload = Schema.Struct({
  id: Schema.Number,
  ms: Schema.Number,
  done: Schema.Boolean,
})
const UploadsState = State({ Ready: { uploads: Schema.Array(Upload) } })
const UploadsEvent = Event({
  Add: { id: Schema.Number, ms: Schema.Number },
  Cancel: { id: Schema.Number },
  CancelAll: {},
  Finished: { id: Schema.Number },
})

const uploads = Machine.make({
  name: "uploads",
  state: UploadsState,
  event: UploadsEvent,
  initial: UploadsState.Ready({ uploads: [] }),
})
  .on(UploadsState.Ready, UploadsEvent.Add, ({ state, event }) =>
    UploadsState.Ready({
      uploads: [...state.uploads, { id: event.id, ms: event.ms, done: false }],
    }),
  )
  .on(UploadsState.Ready, UploadsEvent.Cancel, ({ state, event }) =>
    UploadsState.Ready({
      uploads: state.uploads.filter((upload) => upload.id !== event.id),
    }),
  )
  .on(UploadsState.Ready, UploadsEvent.CancelAll, () =>
    UploadsState.Ready({ uploads: [] }),
  )
  .on(UploadsState.Ready, UploadsEvent.Finished, ({ state, event }) =>
    UploadsState.Ready({
      uploads: state.uploads.map((upload) =>
        upload.id === event.id ? { ...upload, done: true } : upload,
      ),
    }),
  )
  // One run per upload not done yet: one that leaves the list is interrupted.
  .each(UploadsState.Ready, {
    items: (state) => state.uploads.filter((upload) => !upload.done),
    key: (upload) => upload.id,
    run: ({ item }) =>
      Effect.sleep(item.ms).pipe(
        Effect.as(UploadsEvent.Finished({ id: item.id })),
      ),
  })

it.effect("each runs one piece of work per item of the state", () =>
  Effect.gen(function* () {
    const actor = yield* Actor.make(uploads)
    actor.send.Add({ id: 1, ms: 100 })
    actor.send.Add({ id: 2, ms: 200 })
    actor.send.Cancel({ id: 1 })
    yield* TestClock.adjust(200)
    assert.deepStrictEqual(actor.select((state) => state.uploads)(), [
      { id: 2, ms: 200, done: true },
    ])
  }).pipe(Effect.scoped),
)

const parts = anatomy("timer", ["root", "toggle"])

const connect = (
  timer: Handle<typeof TimerState.Type, typeof TimerEvent.Type>,
) => ({
  root: (): Binding => ({ ...parts.root, state: timer.state()._tag }),
  toggle: (): Binding => ({
    ...parts.toggle,
    id: timer.elements.id("toggle"),
    role: "button",
    pressed: timer.matches("Running"),
    onPress: () =>
      timer.matches("Running") ? timer.send.Stop() : timer.send.Start(),
  }),
})

it.live("connect turns a handle into bindings; bind normalizes them", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(
      component(() =>
        Effect.gen(function* () {
          const api = connect(yield* useMachine(timer))
          return h.div(
            { bind: api.root },
            h.button({ bind: api.toggle }, "toggle"),
          )
        }),
      )(),
      container,
    )
    const button = container.querySelector("button")!
    button.click()

    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(
      container.querySelector("[data-part=root]")!.getAttribute("data-state"),
    ).toBe("Running")
    expect(button.getAttribute("data-component")).toBe("timer")
  }).pipe(Effect.scoped),
)
