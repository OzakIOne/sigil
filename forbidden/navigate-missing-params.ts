// `router.navigate` to a route with a path param leaves out `params` (rule 8; SIGIL_MISSING_PARAM at run time).
import { Effect } from "effect"
import { Router } from "sigil/router"
import { noteRoute } from "./notes.ts"

export const open = Effect.gen(function* () {
  yield* (yield* Router).navigate(noteRoute)
})
