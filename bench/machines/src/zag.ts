import { createMachine } from "@zag-js/core"
import * as dialog from "@zag-js/dialog"
import { VanillaMachine } from "@zag-js/vanilla"
import type { Engine, Engines } from "./engine.ts"

// Zag's `send` is batched to a microtask, so it has no `observe`: it is in
// the memory table only, like in Dunky's own benchmark.
// eslint-disable-next-line typescript/no-explicit-any -- Zag's machine schemas are loose here; the bench treats them alike
type Any = any

/** One `bindable` cell per field: Zag's context model. */
const counter = (count: number, initial: () => unknown, next: Any) =>
  createMachine<Any>({
    context({ bindable }: Any) {
      const context: Any = {}
      for (let i = 0; i < count; i++)
        context[`f${i}`] = bindable(() => ({ defaultValue: initial() }))
      return context
    },
    initialState: () => "idle",
    states: { idle: { on: { hit: { actions: ["change"] } } } },
    implementations: {
      actions: {
        change: ({ context }: Any) =>
          context.set("f0", next(context.get("f0"))),
      },
    },
  })

let ids = 0

const engine = (config: Any, props: () => object = () => ({})): Engine => ({
  build: () => {
    const m = new VanillaMachine(config, props())
    m.start()
    return m
  },
  hit: (m) => (m as Any).send({ type: "hit" }),
})

export const engines: Engines = {
  thin: engine(
    counter(
      2,
      () => 0,
      (n: number) => n + 1,
    ),
  ),
  fat: engine(
    counter(
      64,
      () => 0,
      (n: number) => n + 1,
    ),
  ),
  toggle: engine(
    counter(
      1,
      () => false,
      (on: boolean) => !on,
    ),
  ),
  dialog: {
    ...engine(dialog.machine, () => ({ id: `dialog-${++ids}` })),
    hit: (m) => (m as Any).send({ type: "TOGGLE" }),
  },
}
