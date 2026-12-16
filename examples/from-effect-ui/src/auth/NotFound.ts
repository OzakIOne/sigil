import { h } from "sigil/dom"
import { styles } from "../styles.ts"

/**
 * effect/ui's `NotFound` shows the path it did not find (the route union's
 * `/*` param). This port leaves the path out; a sigil `notFoundComponent`
 * that shows it reads `(yield* Router).location()`.
 */
export const NotFound = () =>
  h.div(
    { class: styles.page },
    h.h1({ class: styles.title }, "404 - Page Not Found"),
    h.p({ class: styles.muted }, "This path was not found."),
  )
