import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

/** The upload page `bench/upload-check.ts` drives in Chrome. */
export default defineConfig({
  plugins: [sigil({ server: "./src/server.ts" })],
})
