/**
 * The granularity page with sigil: a header, 1000 static items and a
 * counter, in the same shapes as granularity.effectui.ts. State lives in
 * machines; views read it with `select` and `project`. Every component body
 * and every bound accessor bumps `runs[name]`.
 */
import { Effect, Schema, Scope } from "effect"
import { Event, Machine, State } from "effect-machine"
import { component, For, h, render, type View } from "sigil/dom"
import { type MachineHandle, useMachine } from "sigil/machine"

export const runs: Record<string, number> = {}
const tick = (name: string) => {
  runs[name] = (runs[name] ?? 0) + 1
}

const items = Array.from({ length: 1000 }, (_, i) => `item ${i}`)

const CounterState = State({ Counting: { count: Schema.Number } })
const CounterEvent = Event({ Increment: {} })
type Counter = MachineHandle<typeof CounterState.Type, typeof CounterEvent.Type>
const counter = Machine.make({
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0 }),
}).on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
  CounterState.Counting({ count: state.count + 1 }),
)

/** A list of labels; `Rename` changes one. */
const LabelsState = State({ Shown: { labels: Schema.Array(Schema.String) } })
const LabelsEvent = Event({
  Rename: { index: Schema.Number, label: Schema.String },
})
const labelsMachine = Machine.make({
  state: LabelsState,
  event: LabelsEvent,
  initial: (labels: ReadonlyArray<string>) => LabelsState.Shown({ labels }),
}).on(LabelsState.Shown, LabelsEvent.Rename, ({ state, event }) =>
  LabelsState.Shown({
    labels: state.labels.map((label, i) =>
      i === event.index ? event.label : label,
    ),
  }),
)

const StaticList = component((list: ReadonlyArray<string>) => {
  tick("StaticList")
  return h.ul(list.map((item) => h.li(item)))
})

const CounterView = (handle: Counter) => {
  const count = handle.select((s) => s.count)
  return h.div(
    h.span({ id: "count" }, () => (tick("count text"), String(count()))),
    h.button(
      { id: "inc", onClick: () => handle.send(CounterEvent.Increment) },
      "+",
    ),
  )
}

// Nested: the counter owns its machine, two components below the page.
const LocalCounter = component(() =>
  Effect.gen(function* () {
    tick("Counter")
    return CounterView(yield* useMachine(counter))
  }),
)
const LocalPanel = component(() => {
  tick("Panel")
  return h.section(LocalCounter())
})
const NestedPage = component(() => {
  tick("Page")
  return h.div(h.header(h.h1("Title")), StaticList(items), LocalPanel())
})

// Lifted: the page owns the machine and passes its handle down two levels.
const PropCounter = component((handle: Counter) => {
  tick("Counter")
  return CounterView(handle)
})
const PropPanel = component((handle: Counter) => {
  tick("Panel")
  return h.section(PropCounter(handle))
})
const LiftedPage = component(() =>
  Effect.gen(function* () {
    tick("Page")
    const handle = yield* useMachine(counter)
    return h.div(h.header(h.h1("Title")), StaticList(items), PropPanel(handle))
  }),
)

// Same: the list and the counter in one component.
const SamePage = component(() =>
  Effect.gen(function* () {
    tick("Page")
    const handle = yield* useMachine(counter)
    return h.div(
      h.header(h.h1("Title")),
      h.ul(items.map((item) => h.li(item))),
      CounterView(handle),
    )
  }),
)

// Rows: 1000 child components reading a projection of the list machine; the
// click renames row 500.
const Row = component((label: () => string) => {
  tick("Row")
  return h.li(() => (tick("row text"), label()))
})
const RowsPage = component(() =>
  Effect.gen(function* () {
    tick("Page")
    const list = yield* useMachine(labelsMachine, { input: items })
    const labels = list.project((s) => s.labels)
    return h.div(
      h.button(
        {
          id: "inc",
          onClick: () =>
            list.send(
              LabelsEvent.Rename({
                index: 500,
                label: `${list.state().labels[500]}!`,
              }),
            ),
        },
        "+",
      ),
      h.ul(
        For({
          each: () => items,
          children: (_, i) => Row(() => labels()[i]!),
        }),
      ),
    )
  }),
)

// Texts: 10 000 text nodes that can change, for memory per bound text node.
const texts = Array.from({ length: 10_000 }, (_, i) => `t${i}`)
const TextsPage = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(labelsMachine, { input: texts })
    const labels = list.project((s) => s.labels)
    return h.div(texts.map((_, i) => h.span(() => labels()[i]!)))
  }),
)

export const pages: Record<string, () => View<"div", never, Scope.Scope>> = {
  nested: NestedPage,
  lifted: LiftedPage,
  "lifted-lazy": LiftedPage,
  same: SamePage,
  "same-lazy": SamePage,
  rows: RowsPage,
  texts: TextsPage,
}

/** Renders a page in a Scope that stays open; resolves once it is built. */
export const mount = (container: HTMLElement, variant: string): unknown =>
  Effect.runPromise(
    render(pages[variant]!(), container).pipe(
      Scope.provide(Scope.makeUnsafe()),
    ),
  )
