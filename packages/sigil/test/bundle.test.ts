import { gzipSync } from "node:zlib"
import { sigil } from "@sigil/vite"
import { build, type Rolldown } from "vite"
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"

/**
 * The smallest app: a counter whose count is a machine's state, read with
 * `select`, rendered with `render`. Machines bring Effect, effect-machine and
 * Schema. Measured 2026-12-12: 57,704 B gzip (the signals-only counter it
 * replaced was 3,111 B, without Effect); the budget is that +10%.
 */
const budget = 63_474

it.live(
  "a machine counter stays within its size budget",
  () =>
    Effect.gen(function* () {
      const entry = new URL(
        "../../../bench/vs/counter.sigil.ts",
        import.meta.url,
      )
      const result = (yield* Effect.promise(() =>
        build({
          configFile: false,
          logLevel: "silent",
          plugins: [sigil()],
          build: {
            write: false,
            minify: true,
            rolldownOptions: { input: entry.pathname },
          },
        }),
      )) as Rolldown.RolldownOutput
      const code = result.output
        .map((chunk) => ("code" in chunk ? chunk.code : ""))
        .join("")
      expect(gzipSync(code).length).toBeLessThan(budget)
    }),
  30_000,
)
