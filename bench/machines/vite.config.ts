import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

// The page bench/machines.ts drives in Chrome: sigil, Dunky, XState and Zag
// machines, one library per page load.
export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  plugins: [sigil()],
  build: { target: "es2024" },
})
