// A terminal color map names a color the preset's palette does not have (TS2353).
import { preset } from "@sigil/design"
import { terminalStyle } from "@sigil/style/terminal"

export const terminal = terminalStyle(preset, {
  colors: { "$pink-500": "red" },
})
