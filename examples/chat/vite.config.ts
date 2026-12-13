import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"
import { chatServer } from "./src/server.ts"

export default defineConfig({
  server: { port: 3009 },
  plugins: [sigil(), chatServer()],
})
