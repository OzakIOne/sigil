/**
 * The page bench/kit-a11y.ts drives by keyboard and audits with axe: a modal
 * `Dialog` and three `Tabs` from @sigil/kit, markup spreading their parts.
 */
import { Dialog, Tabs } from "@sigil/kit"
import { Effect, Scope } from "effect"
import { component, render } from "sigil/dom"
import { useMachine } from "sigil/machine"

const sections = ["account", "billing", "danger"] as const

const Page = component(() =>
  Effect.gen(function* () {
    const tabs = Tabs.connect(
      yield* useMachine(Tabs.machine, Tabs.setup({ values: sections })),
    )
    const setup = Dialog.setup({ modal: true })
    const dialog = Dialog.connect(
      yield* useMachine(Dialog.machine, setup),
      setup,
    )
    return (
      <div>
        <h1>Settings</h1>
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
        <section bind={tabs.root}>
          <div aria-label="Settings sections" bind={tabs.list}>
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
      </div>
    )
  }),
)

Effect.runFork(
  render(() => <Page />, document.getElementById("app")!).pipe(
    Scope.provide(Scope.makeUnsafe()),
  ),
)
