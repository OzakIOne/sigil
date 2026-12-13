// Typed composition: an `Avatar` outside its `AvatarGroup` cannot be rendered on its own (TS2345).
import { render } from "sigil/dom"
import { Avatar } from "./notes.ts"

export const app = render(Avatar({ name: "Ada" }), document.body)
