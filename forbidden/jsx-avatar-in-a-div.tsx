// Typed composition in JSX: a `<div>` cannot hold an `Avatar`, a member of `AvatarGroup` (TS2322).
import { Avatar } from "./notes.ts"

export const card = () => <div>{Avatar({ name: "Ada" })}</div>
