// Context in JSX: a parent that does not provide what its members read is not a JSX element (TS2786).
import { ForgetfulGroup, SizedAvatar } from "./notes.ts"

export const card = () => (
  <ForgetfulGroup>{SizedAvatar({ name: "Ada" })}</ForgetfulGroup>
)
