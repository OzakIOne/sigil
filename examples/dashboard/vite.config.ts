import { css } from "@sigil/design"
import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"
import { quotesServer } from "./src/quotesServer.ts"

export default defineConfig({
  plugins: [sigil({ style: css }), quotesServer()],
})
