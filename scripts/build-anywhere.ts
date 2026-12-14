// A build script: Promises and Node's fs, outside Effect.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics nodeBuiltinImport:skip-file
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build, createBuilder, type Rolldown } from "vite"

/**
 * `vite build` of an app with styles and a server entry, run from the repo
 * root into its own `outDir`: the styles resolve from the app's root, not the
 * working directory, and the server lands next to the client, where
 * `vite preview` and `node <outDir>/server/index.js` look for it.
 */
const root = new URL("../examples/todos", import.meta.url).pathname
const outDir = mkdtempSync(join(tmpdir(), "sigil-build-"))
try {
  const builder = await createBuilder({
    configFile: join(root, "vite.config.ts"),
    root,
    logLevel: "silent",
    build: { outDir, emptyOutDir: true },
  })
  await builder.buildApp()
  const missing = [
    "client/index.html",
    "server/handler.js",
    "server/index.js",
  ].filter((file) => !existsSync(join(outDir, file)))
  if (missing.length > 0) {
    console.error(
      `build from another directory is missing ${missing.join(", ")}`,
    )
    process.exitCode = 1
  } else
    console.log("examples/todos builds from the repo root into its outDir.")
} finally {
  rmSync(outDir, { recursive: true })
}

/**
 * A build with several pages (bench/browser: index, kit, cancel): each page
 * loads its own modules only. Gathering every entry's first modules in one
 * chunk would run every page's code on each page.
 */
const pages = new URL("../bench/browser", import.meta.url).pathname
const built = (await build({
  configFile: join(pages, "vite.config.ts"),
  logLevel: "silent",
  build: { write: false },
})) as Rolldown.RolldownOutput
const chunks = new Map(
  built.output.flatMap((file) =>
    file.type === "chunk" ? [[file.fileName, file] as const] : [],
  ),
)
const modulesOf = (entry: string) => {
  const seen = new Set<string>()
  const load = (fileName: string): void => {
    if (seen.has(fileName)) return
    seen.add(fileName)
    chunks.get(fileName)!.imports.forEach(load)
  }
  const first = [...chunks.values()].find(
    (chunk) => chunk.isEntry && chunk.facadeModuleId?.endsWith(entry),
  )
  if (first === undefined)
    throw new Error(
      `${entry} has no entry chunk of its own: the pages were bundled together`,
    )
  load(first.fileName)
  return [...seen].flatMap((fileName) => chunks.get(fileName)!.moduleIds)
}
const leaked = modulesOf("kit.html").filter(
  (id) => id.endsWith("/leaks.tsx") || id.endsWith("/cancel.ts"),
)
if (leaked.length > 0) {
  console.error(`the kit page loads other pages' modules: ${leaked.join(", ")}`)
  process.exitCode = 1
} else console.log("bench/browser's pages each load their own modules.")
