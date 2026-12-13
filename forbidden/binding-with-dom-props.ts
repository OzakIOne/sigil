// A part written with DOM props: a `Binding` is renderer-neutral, `onClick` is unknown (TS2353); write `onPress`, the host normalizes it.
import type { Binding } from "sigil/render"

export const save = (): Binding => ({ onClick: () => {} })
