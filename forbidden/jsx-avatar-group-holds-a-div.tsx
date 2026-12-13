// Typed composition in JSX: an `AvatarGroup` holds only its `Avatar` members, not a `<div>` (TS2322).
import { AvatarGroup } from "./notes.ts"

export const group = () => (
  <AvatarGroup>
    <div />
  </AvatarGroup>
)
