/**
 * What every library implements for bench/machines.ts: the same four
 * scenarios, each a way to build one live machine, send it its event, and
 * observe the field that event changes (the update a view would read).
 *
 * - `thin`: a two-field context; `hit` bumps `f0`.
 * - `fat`: a 64-field context; `hit` bumps `f0`.
 * - `toggle`: one boolean; `hit` flips it (a sigil `valueMachine` without task).
 * - `dialog`: a Closed/Open statechart whose Open state owns work (a document
 *   `keydown` listener, removed on close); `hit` toggles it.
 */
export type Scenario = "thin" | "fat" | "toggle" | "dialog"

export const scenarios: ReadonlyArray<Scenario> = [
  "thin",
  "fat",
  "toggle",
  "dialog",
]

export interface Engine<M = unknown> {
  /** Builds and starts one machine, configured once per scenario and shared by every instance. */
  readonly build: () => M
  /** Sends the scenario's event. */
  readonly hit: (machine: M) => void
  /**
   * Calls `listener` with each new value of the observed field, the way a
   * view reads it; undefined for a library whose `send` is not synchronous.
   */
  readonly observe?: (machine: M, listener: (value: unknown) => void) => void
}

export type Engines = { readonly [S in Scenario]?: Engine }

export const fields = (count: number): Record<string, number> => {
  const context: Record<string, number> = {}
  for (let i = 0; i < count; i++) context[`f${i}`] = 0
  return context
}

/** The Open state's work in every dialog: a listener on the document while open. */
export const whileOpen = (onEscape: () => void) => {
  const listener = (event: KeyboardEvent) => {
    if (event.key === "Escape") onEscape()
  }
  document.addEventListener("keydown", listener)
  return () => document.removeEventListener("keydown", listener)
}
