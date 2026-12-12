import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: [
      "packages/*/test/**/*.test.{ts,tsx}",
      "examples/*/src/**/*.test.{ts,tsx}",
      "examples/*/test/**/*.test.{ts,tsx}",
      "docs/guide/snippets/**/*.test.{ts,tsx}",
    ],
    environment: "happy-dom",
    // `pnpm coverage`: each threshold is the measured number rounded down, so any drop fails.
    coverage: {
      provider: "v8",
      include: ["packages/sigil/src/**", "packages/kit/src/**"],
      reporter: ["text-summary", ["text", { skipFull: true }]],
      reportsDirectory: "node_modules/.cache/coverage",
      thresholds: { lines: 94, branches: 80, functions: 91, statements: 92 },
    },
  },
  oxc: { jsx: { runtime: "automatic", importSource: "@sigil/jsx" } },
  resolve: { dedupe: ["effect", "react", "react-dom"] },
})
