// A `Match` leaves out one of the state's tags: every tag needs a case, so a state added later is not shown as nothing (TS2741: property `Retrying` is missing).
import { Match } from "sigil/render"
import type { MachineHandle } from "sigil/machine"

type Feed =
  | { readonly _tag: "Offline" }
  | { readonly _tag: "Live" }
  | { readonly _tag: "Retrying"; readonly attempt: number }
declare const feed: MachineHandle<Feed, { readonly _tag: "Connect" }>

export const status = Match(feed, {
  Offline: () => "offline",
  Live: () => "live",
})
