// A binding with a role no host knows: `role` is one of the WAI-ARIA roles `Binding` names (TS2820).
import type { Binding } from "sigil/render"

export const part = (): Binding => ({ role: "dialogue" })
