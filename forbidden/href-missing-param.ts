// `route.href()` leaves out the path params it prints (rule 8; SIGIL_MISSING_PARAM at run time).
import { noteRoute } from "./notes.ts"

export const url = noteRoute.href()
