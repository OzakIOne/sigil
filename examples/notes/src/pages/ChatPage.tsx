import { Effect } from "effect"
import { For } from "sigil/dom"
import { useMachine } from "sigil/machine"
import { room } from "../Chat.ts"
import { styles } from "../styles.ts"

/**
 * The chat room: what comes in through the chat port shows here, and Send
 * says the typed line through it. Open the app in two tabs to talk.
 */
export default Effect.fnUntraced(function* () {
  const chat = yield* useMachine(room, {
    name: "chat",
    tools: {
      description: "The chat room shared by this app's tabs.",
      events: { Say: "Says a line in the chat.", Heard: false, Sent: false },
    },
  })
  const lines = chat.project((state) => state.lines)
  let input!: HTMLInputElement
  return (
    <section>
      <h1>Chat</h1>
      <ul class={styles.list} aria-label="Messages">
        <For each={lines}>{(line) => <li>{line.text}</li>}</For>
      </ul>
      <form
        class={styles.actions}
        onSubmit={(event) => {
          event.preventDefault()
          chat.send.Say({ text: input.value })
          input.value = ""
        }}
      >
        <input
          class={styles.input}
          aria-label="Message"
          ref={(el) => (input = el as HTMLInputElement)}
        />
        <button class={styles.button} disabled={() => chat.matches("Sending")}>
          Send
        </button>
      </form>
    </section>
  )
})
