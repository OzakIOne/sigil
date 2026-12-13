import { Effect, FiberSet } from "effect"
import { component } from "sigil/render"
import type { ReplayShape } from "sigil/replay"
import { styles } from "./styles.ts"

/**
 * Time travel over this tab's session: step back and forward through the
 * machine transitions and navigations, then go back to live. While it shows
 * the past, the app ignores clicks and typing. A step is the replay's own
 * Effect, not app state: the buttons run it with a runner owned by this
 * component (`FiberSet.makeRuntime`), so it stops when the footer goes away.
 */
export const TimeTravel = component(
  Effect.fnUntraced(function* ({ replay }: { readonly replay: ReplayShape }) {
    const run = yield* FiberSet.makeRuntime<never, void, never>()
    const travelling = () => replay.at() !== undefined
    return (
      <footer class={styles.travel} aria-label="Time travel">
        <button class={styles.button} onClick={() => void run(replay.back)}>
          ◀ Back
        </button>
        <button
          class={styles.button}
          disabled={() => !travelling()}
          onClick={() => void run(replay.forward)}
        >
          Forward ▶
        </button>
        <button
          class={styles.button}
          disabled={() => !travelling()}
          onClick={() => void run(replay.resume)}
        >
          Live
        </button>
        <span role="status" class={styles.muted}>
          {() => {
            const at = replay.at()
            const steps = replay.steps()
            return at === undefined
              ? `live · ${steps.length} steps`
              : `step ${steps.indexOf(at) + 1} of ${steps.length}`
          }}
        </span>
      </footer>
    )
  }),
)
