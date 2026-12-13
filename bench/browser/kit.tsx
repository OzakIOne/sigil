/**
 * The page bench/kit-a11y.ts drives by keyboard and audits with axe: a modal
 * and a non-modal `Dialog`, and horizontal and vertical `Tabs` from
 * @sigil/kit, markup spreading their parts' bindings.
 */
import { Dialog, Tabs } from "@sigil/kit"
import { Effect, Scope } from "effect"
import { component, render } from "sigil/dom"
import { useMachine } from "sigil/machine"

const sections = ["account", "billing", "danger"] as const
const views = ["list", "grid"] as const

const Page = component(() =>
  Effect.gen(function* () {
    const tabsSetup = Tabs.setup({
      values: sections,
      label: "Settings sections",
    })
    const tabs = Tabs.connect(
      yield* useMachine(Tabs.machine, { ...tabsSetup, id: "tabs" }),
      tabsSetup,
    )
    const verticalSetup = Tabs.setup({
      values: views,
      label: "Views",
      orientation: "vertical",
    })
    const vertical = Tabs.connect(
      yield* useMachine(Tabs.machine, { ...verticalSetup, id: "views" }),
      verticalSetup,
    )
    const setup = Dialog.setup({ modal: true })
    const dialog = Dialog.connect(
      yield* useMachine(Dialog.machine, { ...setup, id: "modal" }),
      setup,
    )
    const noteSetup = Dialog.setup({ modal: false })
    const note = Dialog.connect(
      yield* useMachine(Dialog.machine, { ...noteSetup, id: "note" }),
      noteSetup,
    )
    return (
      <div>
        <h1 id="heading">Settings</h1>
        <button bind={dialog.trigger}>Delete account…</button>
        <div bind={dialog.backdrop} />
        <div bind={dialog.content}>
          <h2 bind={dialog.title}>Delete account?</h2>
          <p bind={dialog.description}>This cannot be undone.</p>
          <label>
            Type your name <input id="name" />
          </label>
          <button id="confirm">Delete</button>
          <button bind={dialog.closeTrigger}>x</button>
        </div>
        <button bind={note.trigger}>Show note</button>
        <div bind={note.content}>
          <h2 bind={note.title}>Note</h2>
          <p bind={note.description}>A non-modal dialog.</p>
          <button bind={note.closeTrigger}>x</button>
        </div>
        <button id="after-note">After the note</button>
        <section bind={tabs.root}>
          <div bind={tabs.list}>
            <button bind={tabs.trigger("account")}>Account</button>
            <button bind={tabs.trigger("billing")}>Billing</button>
            <button bind={tabs.trigger("danger")}>Danger zone</button>
          </div>
          <div bind={tabs.content("account")}>
            <p>Account settings.</p>
          </div>
          <div bind={tabs.content("billing")}>
            <p>Billing settings.</p>
          </div>
          <div bind={tabs.content("danger")}>
            <p>Danger zone.</p>
          </div>
        </section>
        <section bind={vertical.root}>
          <div bind={vertical.list}>
            <button bind={vertical.trigger("list")}>List</button>
            <button bind={vertical.trigger("grid")}>Grid</button>
          </div>
          <div bind={vertical.content("list")}>
            <p>As a list.</p>
          </div>
          <div bind={vertical.content("grid")}>
            <p>As a grid.</p>
          </div>
        </section>
        <div style={{ height: "3000px" }} />
      </div>
    )
  }),
)

Effect.runFork(
  render(() => <Page />, document.getElementById("app")!).pipe(
    Scope.provide(Scope.makeUnsafe()),
  ),
)
