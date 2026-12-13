import type { ReplayShape } from "sigil/replay"
import { styles } from "./styles.ts"

/**
 * Time travel over this tab's session: step back and forward through the
 * machine transitions and navigations, then go back to live. While it shows
 * the past, the app ignores clicks and typing.
 */
export const TimeTravel = ({ replay }: { readonly replay: ReplayShape }) => {
  const travelling = () => replay.at() !== undefined
  return (
    <footer class={styles.travel} aria-label="Time travel">
      <button class={styles.button} onClick={replay.back}>
        ◀ Back
      </button>
      <button
        class={styles.button}
        disabled={() => !travelling()}
        onClick={replay.forward}
      >
        Forward ▶
      </button>
      <button
        class={styles.button}
        disabled={() => !travelling()}
        onClick={replay.resume}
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
}
