// Typed composition: an `AvatarGroup` holds only its `Avatar` members, not a `div` (TS2322).
import { h } from "sigil/dom"
import { AvatarGroup } from "./notes.ts"

export const group = () => AvatarGroup({ children: h.div("x") })
