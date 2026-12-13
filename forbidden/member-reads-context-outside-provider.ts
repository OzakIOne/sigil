// Context: an `Avatar` that reads `AvatarSize` is placed in a group that does not provide it (TS2322).
import { AvatarGroup, SizedAvatar } from "./notes.ts"

export const group = () =>
  AvatarGroup({ children: SizedAvatar({ name: "Ada" }) })
