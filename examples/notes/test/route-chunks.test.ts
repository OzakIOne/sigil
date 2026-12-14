import { gzipSync } from "node:zlib"
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { build, type Plugin, type Rolldown } from "vite"
import { expect } from "vitest"
import { eagerRoutes } from "../../../bench/eager-routes.ts"

const root = `${import.meta.dirname}/..`

/**
 * The JS the home page loads: the client entry chunk and the chunks it
 * imports statically, each gzipped on its own as the browser receives it.
 */
const homePageJs = Effect.fnUntraced(function* (plugins: Array<Plugin>) {
  const result = (yield* Effect.promise(() =>
    build({
      root,
      configFile: `${root}/vite.config.ts`,
      logLevel: "silent",
      plugins,
      build: { write: false },
    }),
  )) as Rolldown.RolldownOutput
  const chunks = new Map(
    result.output.flatMap((file) =>
      file.type === "chunk" ? [[file.fileName, file] as const] : [],
    ),
  )
  const loaded = new Set<string>()
  const load = (fileName: string): void => {
    if (loaded.has(fileName)) return
    loaded.add(fileName)
    chunks.get(fileName)!.imports.forEach(load)
  }
  for (const chunk of chunks.values()) if (chunk.isEntry) load(chunk.fileName)
  return {
    files: loaded.size,
    gzip: [...loaded].reduce(
      (sum, fileName) => sum + gzipSync(chunks.get(fileName)!.code).length,
      0,
    ),
  }
})

it.live(
  "with Route.lazy pages, the home page loads less JS than with every page eager",
  () =>
    Effect.gen(function* () {
      const split = yield* homePageJs([])
      const eager = yield* homePageJs([eagerRoutes()])
      expect(split.gzip).toBeLessThan(eager.gzip)
      expect(split.files).toBe(1)
    }),
  60_000,
)
