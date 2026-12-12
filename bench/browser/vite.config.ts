import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

// The pages bench/leaks.ts (index.html, served at `/` so the router owns the
// URL) and bench/kit-a11y.ts (kit.html) drive in Chrome.
export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  plugins: [sigil()],
  build: {
    rollupOptions: {
      input: {
        index: new URL("index.html", import.meta.url).pathname,
        kit: new URL("kit.html", import.meta.url).pathname,
      },
    },
  },
})
