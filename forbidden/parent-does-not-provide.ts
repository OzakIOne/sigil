// Context: a parent lets its members need `AvatarSize` but does not provide it, so `render` must (SIGIL_MISSING_SERVICE).
import { Effect } from "effect"
import { render } from "sigil/dom"
import { ForgetfulGroup, SizedAvatar } from "./notes.ts"

const group = ForgetfulGroup({ children: SizedAvatar({ name: "Ada" }) })

export const main = (el: HTMLElement) =>
  Effect.runFork(Effect.scoped(render(group, el)))
