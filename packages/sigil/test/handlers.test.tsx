import { it } from "@effect/vitest"
import { Data, Deferred, Effect, Exit, Fiber, Schema, Scope } from "effect"
import { Event as MachineEvent, Machine, State } from "effect-machine"
import { expect } from "vitest"
import { component, h, render, renderUnsafe, Show } from "sigil/dom"
import type { JSX } from "@sigil/jsx/jsx-runtime"
import { useMachine } from "sigil/machine"
// test driver: these tests exercise the renderer, fed by a plain signal
import { signal } from "../src/signal/core.ts"

const click = (el: Element | null) =>
  el!.dispatchEvent(new Event("click", { bubbles: true }))

const CounterState = State({ Counting: { count: Schema.Number } })
const CounterEvent = MachineEvent({ Increment: {} })
const counter = Machine.make({
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0 }),
}).on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
  CounterState.Counting({ count: state.count + 1 }),
)

it.effect("an Effect handler runs in the component's runtime", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const Counter = component(() =>
      Effect.gen(function* () {
        const handle = yield* useMachine(counter)
        const count = handle.select((s) => s.count)
        return h.button(
          { onClick: Effect.sync(() => handle.send(CounterEvent.Increment)) },
          () => String(count()),
        )
      }),
    )
    yield* render(Counter(), container)
    click(container.querySelector("button"))
    click(container.querySelector("button"))
    expect(container.textContent).toBe("2")
  }).pipe(Effect.scoped),
)

it.live("a second click while the handler runs is ignored", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const gate = yield* Deferred.make<void>()
    let runs = 0
    yield* render(
      h.button({
        onClick: Effect.fnUntraced(function* () {
          runs++
          yield* Deferred.await(gate)
        }),
      }),
      container,
    )
    const button = container.querySelector("button")
    click(button)
    click(button)
    expect(runs).toBe(1)
    yield* Deferred.succeed(gate, undefined)
    yield* Effect.yieldNow
    click(button)
    expect(runs).toBe(2)
  }).pipe(Effect.scoped),
)

it.live("a second submit while the handler runs is ignored", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const gate = yield* Deferred.make<void>()
    let sent = 0
    yield* render(
      <form
        onSubmit={(event) => {
          event.preventDefault()
          return Effect.gen(function* () {
            sent++
            yield* Deferred.await(gate)
          })
        }}
      >
        <button type="submit">Save</button>
      </form>,
      container,
    )
    const form = container.querySelector("form")!
    form.dispatchEvent(new Event("submit", { cancelable: true }))
    form.dispatchEvent(new Event("submit", { cancelable: true }))
    expect(sent).toBe(1)
    yield* Deferred.succeed(gate, undefined)
    yield* Effect.yieldNow
    form.dispatchEvent(new Event("submit", { cancelable: true }))
    expect(sent).toBe(2)
  }).pipe(Effect.scoped),
)

it.live("other events are not guarded", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    let runs = 0
    yield* render(
      h.input({
        onInput: Effect.gen(function* () {
          runs++
          return yield* Effect.never
        }),
      }),
      container,
    )
    const input = container.querySelector("input")!
    input.dispatchEvent(new Event("input"))
    input.dispatchEvent(new Event("input"))
    expect(runs).toBe(2)
  }).pipe(Effect.scoped),
)

it.live("removing the component interrupts its running handler", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const shown = signal(true)
    const interrupted = yield* Deferred.make<void>()
    const Saver = component(function Saver() {
      return Effect.succeed(
        h.button({
          onClick: Effect.never.pipe(
            Effect.onInterrupt(() => Deferred.succeed(interrupted, undefined)),
          ),
        }),
      )
    })
    yield* render(h.main(Show({ when: shown, children: Saver() })), container)
    click(container.querySelector("button"))
    yield* Effect.yieldNow
    expect(Deferred.isDoneUnsafe(interrupted)).toBe(false)
    shown.set(false)
    yield* Deferred.await(interrupted).pipe(Effect.timeout("1 second"))
    expect(container.querySelector("button")).toBe(null)
  }).pipe(Effect.scoped),
)

it.live("closing the render's Scope interrupts a running handler", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const scope = yield* Scope.make()
    const started = yield* Deferred.make<void>()
    const fiber = yield* Effect.forkChild(Deferred.await(started))
    let interrupted = false
    yield* render(
      h.button({
        onClick: Effect.andThen(
          Deferred.succeed(started, undefined),
          Effect.never,
        ).pipe(
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              interrupted = true
            }),
          ),
        ),
      }),
      container,
    ).pipe(Scope.provide(scope))
    click(container.querySelector("button"))
    yield* Fiber.join(fiber)
    yield* Scope.close(scope, Exit.void)
    expect(interrupted).toBe(true)
  }),
)

it("a plain function handler still works without a runtime", () => {
  const container = document.createElement("div")
  const count = signal(0)
  const dispose = renderUnsafe(
    h.button({ onClick: () => count.update((n) => n + 1) }, () =>
      String(count()),
    ),
    container,
  )
  click(container.querySelector("button"))
  click(container.querySelector("button"))
  expect(container.textContent).toBe("2")
  dispose()
})

it("a function returning an Effect under renderUnsafe is reported, not dropped", () => {
  const container = document.createElement("div")
  const dispose = renderUnsafe(
    h.button({ onClick: () => Effect.void }, "go"),
    container,
  )
  const reported: Array<string> = []
  const onError = (event: ErrorEvent) => {
    reported.push(String(event.error?.message ?? event.message))
    event.preventDefault()
  }
  window.addEventListener("error", onError)
  try {
    click(container.querySelector("button"))
  } catch (error) {
    reported.push(String((error as Error).message))
  } finally {
    window.removeEventListener("error", onError)
    dispose()
  }
  expect(reported.join("\n")).toContain("[SIGIL_NO_RUNTIME]")
})

class Oops extends Data.TaggedError("Oops") {}

type Extends<A, B> = [A] extends [B] ? true : false
type JsxClick = NonNullable<JSX.IntrinsicElements["button"]["onClick"]>
const jsxRefuses: Extends<() => Effect.Effect<void, Oops>, JsxClick> = false
const jsxTakes: Extends<() => Effect.Effect<void>, JsxClick> = true

/** Type checks only: never called. */
export const refused = () => [
  jsxRefuses,
  jsxTakes,
  // @ts-expect-error: a handler cannot fail
  h.button({ onClick: Effect.fail(new Oops()) }),
  // @ts-expect-error: a handler cannot fail
  h.button({ onClick: () => Effect.fail(new Oops()) }),
  // @ts-expect-error: a handler cannot need a service
  h.button({ onClick: Effect.service(Scope.Scope) }),
]
