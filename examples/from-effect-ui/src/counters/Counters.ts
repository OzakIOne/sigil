import { Effect, Schema } from "effect"
import { h } from "sigil/dom"
import { component, For } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { useTitle } from "../head.ts"
import { styles } from "../styles.ts"

/** One counter: its own machine, so it keeps its count while the list around it changes. */
export const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Decrement: {}, Increment: {} },
  on: {
    Decrement: (count) => count - 1,
    Increment: (count) => count + 1,
  },
})

const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.div(
      { class: styles.row },
      h.button(
        {
          class: styles.button,
          "aria-label": "Decrement",
          onClick: () => handle.send.Decrement(),
        },
        "-",
      ),
      // `<output>` has the implicit role `status`; sigil's locators do not know it.
      h.output({ role: "status" }, () => String(handle.value())),
      h.button(
        {
          class: styles.button,
          "aria-label": "Increment",
          onClick: () => handle.send.Increment(),
        },
        "+",
      ),
    )
  }),
)

/** The list holds only the ids; each row's count is its own counter's. */
export const counters = valueMachine({
  name: "counters",
  schema: Schema.Struct({
    counterIds: Schema.Array(Schema.Number),
    nextCounterId: Schema.Number,
  }),
  initial: { counterIds: [1, 2, 3], nextCounterId: 4 },
  events: { Add: {}, Remove: { id: Schema.Number } },
  on: {
    Add: ({ counterIds, nextCounterId }) => ({
      counterIds: [...counterIds, nextCounterId],
      nextCounterId: nextCounterId + 1,
    }),
    Remove: (list, { id }) => ({
      ...list,
      counterIds: list.counterIds.filter((counterId) => counterId !== id),
    }),
  },
})

export const Counters = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counters)
    const ids = handle.select((value) => value.counterIds)
    useTitle(() => `Counters (${ids().length})`)
    return h.div(
      { class: styles.page },
      h.h1({ class: styles.title }, "Counters"),
      h.p(
        { class: styles.muted },
        "Each row is a Counter child keyed by its id. The parent holds only the list of ids, and each Counter keeps its own count, so adding, updating or removing one leaves the others as they were.",
      ),
      h.div(
        { class: styles.column },
        For({
          each: ids,
          children: (id) => {
            // effect/ui: `h.id("label", id)`; here the ids of the list's own actor.
            const label = handle.elements.id(`label-${id}`)
            return h.div(
              { class: styles.row, role: "group", "aria-labelledby": label },
              h.span({ id: label, class: styles.muted }, `Counter ${id}`),
              Counter(),
              h.button(
                {
                  class: styles.quiet,
                  onClick: () => handle.send.Remove({ id }),
                },
                "Remove",
              ),
            )
          },
        }),
      ),
      h.button(
        { class: styles.button, onClick: () => handle.send.Add() },
        "+ Add Counter",
      ),
    )
  }),
)
