import { css } from "@sigil/design"
import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [sigil({ style: css })],
  oxc: { jsx: { runtime: "automatic", importSource: "react" } },
  resolve: { dedupe: ["react", "react-dom"] },
})
