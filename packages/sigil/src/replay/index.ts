import { layer, make, Replay as Tag } from "./replay.ts"

export { Session, type Place, type ReplayShape } from "./replay.ts"

/**
 * Time travel over the event log: `yield* Replay` reads it (`goTo`, `back`,
 * `forward`, `resume`, `session`, `load`, `at`, `steps`).
 * `Replay.layer` needs an `EventLog`; `Replay.make(log)` builds one by hand.
 */
export const Replay = Object.assign(Tag, { layer, make })
