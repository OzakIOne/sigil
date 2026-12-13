// Typed composition: an `Avatar` is a member of `AvatarGroup`, so a `div` cannot hold it (TS2769).
import { h } from "sigil/dom"
import { Avatar } from "./notes.ts"

export const card = () => h.div(Avatar({ name: "Ada" }))
