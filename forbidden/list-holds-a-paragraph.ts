// Content model: a `ul` holds only `li` elements, not a `p` (h builder).
import { h } from "sigil/dom"

export const list = () => h.ul(h.p("x"))
