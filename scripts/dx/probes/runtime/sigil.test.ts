import { Effect, Schema } from "effect"
import { expect, test } from "vitest"
import { component, h, render } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"
import { observe, record } from "./record.ts"

// A missing service and route data read outside its route are type errors in
// sigil (probes/sigil/missing-service.ts, probes/sigil/outside-route.tsx), so
// only the reactive read has a runtime probe.

const count = valueMachine({
  value: Schema.Number,
  initial: 0,
  on: (fields) => ({ Set: fields({ to: Schema.Number }, (_, { to }) => to) }),
})

test("non-reactive read", async () => {
  const container = document.createElement("div")
  // The mistake: the value is read once while the view is built.
  const Counter = component(() =>
    Effect.gen(function* () {
      const counter = yield* useMachine(count)
      queueMicrotask(() => counter.send.Set({ to: 1 }))
      return h.p(counter.value())
    }),
  )
  let shown = ""
  const observed = await observe(() =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* render(Counter(), container)
          yield* Effect.sleep(5)
          shown = container.textContent ?? ""
        }),
      ),
    ),
  )
  record("sigil", "non-reactive", observed, { updated: shown === "1" })
  expect(shown).toBe("0")
})
