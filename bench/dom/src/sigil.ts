import { Effect, Schema, Scope } from "effect"
import { Event, Machine, State } from "effect-machine"
import { component, For, h, render } from "sigil/dom"
import { type MachineHandle, useMachine } from "sigil/machine"
import { selector } from "sigil/signal"
import { type Bench, labels } from "./data.ts"

const Row = Schema.Struct({ id: Schema.Number, label: Schema.String })
const TableState = State({
  Shown: { rows: Schema.Array(Row), selected: Schema.Number },
})
const TableEvent = Event({
  Fill: { count: Schema.Number },
  Append: { count: Schema.Number },
  Update: {},
  Clear: {},
  Swap: {},
  Select: { id: Schema.Number },
  Remove: { index: Schema.Number },
})
type Table = MachineHandle<typeof TableState.Type, typeof TableEvent.Type>

/** The table's state: one machine; the events are what the bench buttons do. */
const table = Machine.make({
  state: TableState,
  event: TableEvent,
  initial: TableState.Shown({ rows: [], selected: 0 }),
})
  .on(TableState.Shown, TableEvent.Fill, ({ state, event }) =>
    TableState.Shown({ ...state, rows: labels(event.count) }),
  )
  .on(TableState.Shown, TableEvent.Append, ({ state, event }) =>
    TableState.Shown({
      ...state,
      rows: [...state.rows, ...labels(event.count)],
    }),
  )
  .on(TableState.Shown, TableEvent.Update, ({ state }) =>
    TableState.Shown({
      ...state,
      rows: state.rows.map((row, i) =>
        i % 10 === 0 ? { ...row, label: `${row.label} !!!` } : row,
      ),
    }),
  )
  .on(TableState.Shown, TableEvent.Clear, ({ state }) =>
    TableState.Shown({ ...state, rows: [] }),
  )
  .on(TableState.Shown, TableEvent.Swap, ({ state }) => {
    if (state.rows.length < 999) return state
    const rows = [...state.rows]
    rows[1] = state.rows[998]!
    rows[998] = state.rows[1]!
    return TableState.Shown({ ...state, rows })
  })
  .on(TableState.Shown, TableEvent.Select, ({ state, event }) =>
    TableState.Shown({ ...state, selected: event.id }),
  )
  .on(TableState.Shown, TableEvent.Remove, ({ state, event }) =>
    TableState.Shown({
      ...state,
      rows: state.rows.filter((_, i) => i !== event.index),
    }),
  )

/**
 * The same table with sigil's builder: the rows are the table machine's
 * state, read through one projection (no actor, no signal of its own per
 * row), in a keyed For.
 */
export const sigil = (tbody: HTMLElement): Promise<Bench> => {
  let handle!: Table
  const View = component(() =>
    Effect.gen(function* () {
      handle = yield* useMachine(table)
      const rows = handle.project((s) => s.rows)
      const isSelected = selector(handle.select((s) => s.selected))
      const send = handle.send
      return For({
        each: rows,
        key: (row) => row.id,
        children: (row) =>
          h.tr(
            { class: () => (isSelected(row.id) ? "danger" : "") },
            h.td({ class: "col-md-1" }, String(row.id)),
            h.td(
              { class: "col-md-4" },
              h.a(
                { onClick: () => send(TableEvent.Select({ id: row.id })) },
                () => row.label,
              ),
            ),
            h.td(
              { class: "col-md-1" },
              h.a(
                {
                  onClick: () =>
                    send(
                      TableEvent.Remove({
                        index: handle
                          .state()
                          .rows.findIndex((r) => r.id === row.id),
                      }),
                    ),
                },
                h.span({
                  class: "glyphicon glyphicon-remove",
                  "aria-hidden": "true",
                }),
              ),
            ),
            h.td({ class: "col-md-6" }),
          ),
      })
    }),
  )
  const send = (event: typeof TableEvent.Type) => handle.send(event)
  const bench: Bench = {
    run: () => send(TableEvent.Fill({ count: 1000 })),
    runLots: () => send(TableEvent.Fill({ count: 10000 })),
    add: () => send(TableEvent.Append({ count: 1000 })),
    update: () => send(TableEvent.Update),
    clear: () => send(TableEvent.Clear),
    swap: () => send(TableEvent.Swap),
    select: (index) =>
      send(TableEvent.Select({ id: handle.state().rows[index]?.id ?? 0 })),
    remove: (index) => send(TableEvent.Remove({ index })),
  }
  return Effect.runPromise(
    render(View(), tbody).pipe(
      Scope.provide(Scope.makeUnsafe()),
      Effect.as(bench),
    ),
  )
}
