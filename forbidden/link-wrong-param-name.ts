// A Link names a param its route does not have (rule 8).
import { Link } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const link = () =>
  Link({ to: noteRoute, params: { slug: "a" }, children: "Note" })
