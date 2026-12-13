import { css } from "@sigil/design"
import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [sigil({ style: css, server: "./src/server.ts" })],
})
