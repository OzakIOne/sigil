// Typed composition in JSX: a member is not a JSX tag, even inside its parent; call it (TS2786).
import { Avatar, AvatarGroup } from "./notes.ts"

export const group = () => (
  <AvatarGroup>
    <Avatar name="Ada" />
  </AvatarGroup>
)
