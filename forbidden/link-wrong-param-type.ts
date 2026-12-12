// A Link gives a number param a string (rule 8).
import { Link } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const link = () =>
  Link({ to: noteRoute, params: { id: "1" }, children: "Note" })
