import { Dialog } from "@sigil/kit"
import { Effect } from "effect"
import type { Route } from "sigil/router"
import { Event } from "effect-machine"
import { Schema } from "effect"
import { useMachine, valueMachine } from "sigil/machine"
import type { noteRoute } from "./routes.tsx"

const Clicks = Event({ Click: {} })
const clicks = valueMachine({
  value: Schema.Number,
  initial: 0,
  event: Clicks,
  update: (count) => count + 1,
})

export const NotePage = (note: Route.MatchHandle<typeof noteRoute>) =>
  Effect.gen(function* () {
    const counter = yield* useMachine(clicks)
    const count = counter.select((s) => s.value)
    const setup = Dialog.setup({ modal: true })
    const dialog = Dialog.connect(
      yield* useMachine(Dialog.machine, setup),
      setup,
    )
    return (
      <section>
        <h1 id="title">{() => note.data().title}</h1>
        <button id="inc" onClick={() => counter.send(Clicks.Click)}>
          clicked {count}
        </button>
        <p id="marker">version 1</p>
        <button bind={dialog.trigger}>Open</button>
        <div bind={dialog.content}>
          <h2 bind={dialog.title}>{() => note.data().title}</h2>
          <button bind={dialog.closeTrigger}>Close</button>
        </div>
      </section>
    )
  })
