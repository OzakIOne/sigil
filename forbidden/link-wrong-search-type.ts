// A Link gives a string search param a number (rule 8).
import { Link } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const link = () =>
  Link({
    to: noteRoute,
    params: { id: 1 },
    search: { tab: 2 },
    children: "Note",
  })
