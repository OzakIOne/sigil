// `sigil({ style })` is given the preset: it takes the css instance (`createCss(preset)`), the one the app's calls import (TS2322).
import { preset } from "@sigil/design"
import { sigil } from "@sigil/vite"

export const plugins = sigil({ style: preset })
