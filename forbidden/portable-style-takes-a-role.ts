// A portable style fills with a role: the design vocabulary takes palette colors (`$white`), which every host can draw (TS2322).
import type { PortableStyle } from "@sigil/style"
import type { preset } from "@sigil/design"

export const card: PortableStyle<typeof preset> = { $frame: { fill: "panel" } }
