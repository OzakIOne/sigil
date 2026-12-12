// A Link to a route with a path param leaves out `params` (rule 8; SIGIL_MISSING_PARAM at run time).
import { Link } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const link = () => Link({ to: noteRoute, children: "Note" })
