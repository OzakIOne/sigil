// A web style colors with a raw value: `color` takes a role of the preset (`text`, `muted`…), not a hex (TS2322).
import { css } from "@sigil/design"

export const alert = css.class({ color: "#ff0000" })
