import { Dialog, Tabs } from "@sigil/kit"
import { useMachine, valueMachine } from "sigil/machine"
import { Effect, Schema } from "effect"
import { styles } from "../styles.ts"

const sections = ["profile", "danger"] as const

/** Whether the account is deleted. */
const accountDeleted = valueMachine({
  schema: Schema.Boolean,
  initial: false,
  events: { Delete: {} },
  on: { Delete: () => true },
})

export default Effect.fnUntraced(function* () {
  const tabsSetup = Tabs.setup({ values: sections })
  const tabs = Tabs.connect(
    yield* useMachine(Tabs.machine, tabsSetup),
    tabsSetup,
  )
  const account = yield* useMachine(accountDeleted, {
    name: "account",
    tools: { events: { Delete: "Deletes the user's account." } },
  })
  const deleteDialog = Dialog.setup({ autoCloseMs: 10_000 })
  const dialog = Dialog.connect(
    yield* useMachine(Dialog.machine, deleteDialog),
    deleteDialog,
  )
  return (
    <section bind={tabs.root}>
      <h1>Settings</h1>
      <div class={styles.tabs} bind={tabs.list}>
        <button class={styles.tab} bind={tabs.trigger("profile")}>
          Profile
        </button>
        <button class={styles.tab} bind={tabs.trigger("danger")}>
          Danger zone
        </button>
      </div>
      <div bind={tabs.content("profile")}>
        <p>
          Arrow keys move between tabs. The behaviour is a machine; this markup
          is just one way to draw it.
        </p>
      </div>
      <div bind={tabs.content("danger")}>
        <button class={styles.button} bind={dialog.trigger}>
          {() => (account.value() ? "Deleted" : "Delete account…")}
        </button>
        <div class={styles.backdrop} bind={dialog.backdrop} />
        <div class={styles.dialog} bind={dialog.content}>
          <h2 bind={dialog.title}>Delete account?</h2>
          <p bind={dialog.description}>
            Escape, a click outside or 10 seconds closes this dialog.
          </p>
          <div class={styles.actions}>
            <button
              class={styles.button}
              onClick={() => {
                account.send.Delete()
                dialog.setOpen(false)
              }}
            >
              Delete
            </button>
            <button class={styles.button} bind={dialog.closeTrigger}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </section>
  )
})
