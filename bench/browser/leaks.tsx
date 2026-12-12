/**
 * The page bench/leaks.ts mounts and unmounts 50 times: a 1,000-row keyed
 * `For`, a modal `Dialog` from @sigil/kit and a routed app (browser history,
 * a loader, `Link`, `Outlet`). `window.leaks.mount(part)` renders one of them in
 * a Scope; `unmount()` closes it, which must leave no node, listener or fiber.
 */
// The driver awaits unmount() through Playwright.
// @effect-diagnostics asyncFunction:skip-file
import { Dialog } from "@sigil/kit"
import { Effect, Exit, Layer, Schema, Scope } from "effect"
import { Event, Machine, State } from "effect-machine"
import { Reactivity } from "effect/reactivity"
import { component, For, h, render } from "sigil/dom"
import { useMachine } from "sigil/machine"
import { History, Link, Outlet, Route, Router, RouterView } from "sigil/router"

const ListState = State({
  Shown: {
    rows: Schema.Array(
      Schema.Struct({ id: Schema.Number, label: Schema.String }),
    ),
  },
})
const ListEvent = Event({ Shout: { id: Schema.Number } })
const listMachine = Machine.make({
  state: ListState,
  event: ListEvent,
  initial: ListState.Shown({
    rows: Array.from({ length: 1000 }, (_, id) => ({ id, label: `row ${id}` })),
  }),
}).on(ListState.Shown, ListEvent.Shout, ({ state, event }) =>
  ListState.Shown({
    rows: state.rows.map((row) =>
      row.id === event.id ? { ...row, label: `${row.label}!` } : row,
    ),
  }),
)

const List = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(listMachine)
    const rows = list.project((s) => s.rows)
    return h.table(
      h.tbody(
        For({
          each: rows,
          key: (row) => row.id,
          children: (row) =>
            h.tr(
              h.td(String(row.id)),
              h.td(
                h.a(
                  { onClick: () => list.send(ListEvent.Shout({ id: row.id })) },
                  () => row.label,
                ),
              ),
            ),
        }),
      ),
    )
  }),
)

const DialogDemo = component(() =>
  Effect.gen(function* () {
    const setup = Dialog.setup({ modal: true })
    const dialog = Dialog.connect(
      yield* useMachine(Dialog.machine, setup),
      setup,
    )
    return (
      <div>
        <button bind={dialog.trigger}>Open</button>
        <div bind={dialog.backdrop} />
        <div bind={dialog.content}>
          <h2 bind={dialog.title}>Title</h2>
          <p bind={dialog.description}>Description</p>
          <input aria-label="Name" />
          <button bind={dialog.closeTrigger}>x</button>
        </div>
      </div>
    )
  }),
)

const rootRoute = Route.root({})
const homeRoute = Route.make(rootRoute, { path: "/" })
const itemRoute = Route.make(rootRoute, {
  path: "items/:id",
  params: { id: Schema.NumberFromString },
  loader: ({ params }) => Effect.succeed({ title: `Item ${params.id}` }),
})
const pages = [
  Route.page(rootRoute, () =>
    h.div(
      h.nav(
        Link({ to: homeRoute, children: "Home" }),
        Link({ to: itemRoute, params: { id: 42 }, children: "Item 42" }),
      ),
      h.main(Outlet()),
    ),
  ),
  Route.page(homeRoute, () => h.h1({ id: "home" }, "Home")),
  Route.page(itemRoute, (item) =>
    h.h1({ id: "item" }, () => item.data().title),
  ),
]

const parts = {
  list: (el: HTMLElement) => render(List(), el),
  dialog: (el: HTMLElement) => render(() => <DialogDemo />, el),
  route: (el: HTMLElement) =>
    Layer.build(
      Layer.effectDiscard(render(RouterView(), el)).pipe(
        Layer.provide(Router.layer({ root: rootRoute, pages })),
        Layer.provide([History.layerBrowser, Reactivity.layer]),
      ),
    ),
}
export type Part = keyof typeof parts

const container = document.getElementById("app")!
let scope: Scope.Closeable | undefined

const leaks = {
  mount: (part: Part) => {
    history.replaceState(null, "", "/")
    const opened = Scope.makeUnsafe()
    scope = opened
    const el = document.createElement("div")
    container.append(el)
    return Effect.runPromise(
      parts[part](el).pipe(Effect.asVoid, Scope.provide(opened)),
    )
  },
  unmount: async () => {
    const closing = scope
    scope = undefined
    if (closing !== undefined)
      await Effect.runPromise(Scope.close(closing, Exit.void))
    // Closing the Scope must remove everything it rendered; only the empty
    // wrapper this page created is left to drop.
    const left = container.querySelectorAll("*").length - 1
    if (left !== 0) throw new Error(`unmount left ${left} elements`)
    container.replaceChildren()
  },
}
;(window as unknown as { leaks: typeof leaks }).leaks = leaks
