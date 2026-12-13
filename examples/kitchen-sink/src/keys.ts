import { Route } from "sigil/router"

/** The app's reactivity keys: a write to the Api invalidates them, and the loaders that read them reload. */
export const key = Route.keys<{
  readonly invoices: void
  readonly invoice: number
  readonly users: void
}>()
