import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"
import { css } from "./src/design.ts"

export default defineConfig({
  plugins: [sigil({ style: css, server: "./src/server.ts" })],
})
