import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"
import { boardServer } from "./src/server.ts"

export default defineConfig({
  server: { port: 3011 },
  plugins: [sigil(), boardServer()],
})
