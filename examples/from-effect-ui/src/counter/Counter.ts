import { Effect, Schema } from "effect"
import { h } from "sigil/dom"
import { component } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { useTitle } from "../head.ts"
import { styles } from "../styles.ts"

/** The count and the three buttons that change it (effect/ui's `Counter` example). */
export const counter = valueMachine({
  name: "counter",
  schema: Schema.Struct({ count: Schema.Number }),
  initial: { count: 0 },
  events: { Decrement: {}, Increment: {}, Reset: {} },
  on: {
    Decrement: ({ count }) => ({ count: count - 1 }),
    Increment: ({ count }) => ({ count: count + 1 }),
    Reset: () => ({ count: 0 }),
  },
})

export const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((value) => value.count)
    useTitle(() => `Counter: ${count()}`)
    return h.div(
      { class: styles.page },
      h.p({ class: styles.display }, () => String(count())),
      h.div(
        { class: styles.row },
        h.button(
          { class: styles.button, onClick: () => handle.send.Decrement() },
          "-",
        ),
        h.button(
          { class: styles.button, onClick: () => handle.send.Reset() },
          "Reset",
        ),
        h.button(
          { class: styles.button, onClick: () => handle.send.Increment() },
          "+",
        ),
      ),
    )
  }),
)
