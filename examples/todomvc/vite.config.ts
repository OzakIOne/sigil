import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [sigil({ server: "./src/server.ts" })],
})
