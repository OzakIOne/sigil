// A `class` list entry is a number: entries are class names or falsy, so `count() > 0 && "up"` is meant (TS2769: `h` finds no overload whose props take it).
import { h } from "sigil/dom"

declare const count: () => number

export const cell = h.td({ class: ["num", () => count()] }, "1")
