// A build script: Promises and Node's fs, outside Effect.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics nodeBuiltinImport:skip-file
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBuilder } from "vite"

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
