import { it } from "@effect/vitest"
import { DevtoolsPanel } from "@sigil/devtools"
import { Effect, Layer } from "effect"
import { expect } from "vitest"
import { h, render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { Replay } from "sigil/replay"

const app = Layer.effectDiscard(render(h.main("the app"), document.body))

// The panel goes around the Layer that renders the app, inside the event log and the replay.
const App = app.pipe(
  Layer.provide(DevtoolsPanel.layer),
  Layer.provide(Replay.layer),
  Layer.provide(EventLog.layer()),
)

it.effect("the panel is a shadow root next to the app", () =>
  Effect.gen(function* () {
    yield* Layer.build(App)
    const panel = document.querySelector("sigil-devtools")!.shadowRoot!
    expect(panel.querySelector("button")!.textContent).toBe("sigil devtools")
  }).pipe(Effect.scoped),
)
