/**
 * The two `<select value>` cases of packages/sigil/test/select.test.ts, for
 * bench/select-check.ts: a select mounted again after a pick, and a select
 * whose value names an option added later.
 */
import { Effect, Schema } from "effect"
import { h, render } from "sigil/dom"
import { component, For, Show } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"

const sizes = valueMachine({
  name: "size",
  schema: Schema.String,
  initial: "s",
  events: { Picked: { size: Schema.String } },
  on: { Picked: (_, { size }) => size },
})

const shown = valueMachine({
  name: "shown",
  schema: Schema.Boolean,
  initial: true,
  events: { Toggle: {} },
  on: { Toggle: (open) => !open },
})

const options = valueMachine({
  name: "options",
  schema: Schema.Array(Schema.String),
  initial: ["s"],
  events: { Add: { size: Schema.String } },
  on: { Add: (list, { size }) => [...list, size] },
})

const App = component(() =>
  Effect.gen(function* () {
    const size = yield* useMachine(sizes)
    const open = yield* useMachine(shown)
    const list = yield* useMachine(options)
    return h.div(
      h.button({ id: "toggle", onClick: () => open.send.Toggle() }, "Toggle"),
      Show({
        when: open.value,
        children: () =>
          h.select(
            {
              id: "picker",
              value: size.value,
              onChange: (event: Event) =>
                size.send.Picked({
                  size: (event.target as HTMLSelectElement).value,
                }),
            },
            h.option({ value: "s" }, "Small"),
            h.option({ value: "l" }, "Large"),
          ),
      }),
      h.button(
        { id: "add", onClick: () => list.send.Add({ size: "l" }) },
        "Add",
      ),
      h.select(
        { id: "growing", value: "l" },
        For({
          each: list.value,
          children: (option) => h.option({ value: option }, option),
        }),
      ),
    )
  }),
)

render(App(), document.getElementById("app")!).pipe(
  Effect.andThen(Effect.never),
  Effect.scoped,
  Effect.runFork,
)
