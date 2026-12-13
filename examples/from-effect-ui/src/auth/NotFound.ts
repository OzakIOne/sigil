import { h } from "sigil/dom"
import { styles } from "../styles.ts"

/**
 * effect/ui's `NotFound` shows the path it did not find (the route union's
 * `/*` param). A sigil `notFoundComponent` must need no service, so it
 * cannot read the `Router`'s location: the path is left out.
 */
export const NotFound = () =>
  h.div(
    { class: styles.page },
    h.h1({ class: styles.title }, "404 - Page Not Found"),
    h.p({ class: styles.muted }, "This path was not found."),
  )
