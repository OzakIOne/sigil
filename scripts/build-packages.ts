// A build script: Node's fs and child_process, outside Effect.
// @effect-diagnostics nodeBuiltinImport:skip-file
import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"

/**
 * Builds every package under `packages/` into its `dist/`: `.js` and `.d.ts`
 * from one tsc run over `tsconfig.build.json` (the repo's compiler options),
 * plus the `.d.ts` files written by hand (`@sigil/vite/template`). A package's
 * `exports` point at `src/*.ts`, so the repo resolves sources; its
 * `publishConfig.exports` point at `dist/`, which `pnpm pack` and `pnpm
 * publish` use. Fails when a `publishConfig` export has no built file.
 */
const root = new URL("..", import.meta.url).pathname
const packagesDir = join(root, "packages")
const names = readdirSync(packagesDir).filter((name) =>
  existsSync(join(packagesDir, name, "package.json")),
)
const out = mkdtempSync(join(tmpdir(), "sigil-packages-"))

const files = (dir: string): ReadonlyArray<string> =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : [join(dir, entry.name)],
  )

/** Declarations keep tsc's `./x.ts` specifiers: point them at the built `./x.js`. */
const relink = (file: string) => {
  const source = readFileSync(file, "utf8")
  const next = source.replace(
    /((?:from |import\()["'])(\.{1,2}\/[^"']+)\.tsx?(["'])/g,
    (whole, before: string, path: string, after: string) =>
      existsSync(join(dirname(file), `${path}.d.ts`))
        ? `${before}${path}.js${after}`
        : whole,
  )
  if (next !== source) writeFileSync(file, next)
}

try {
  execFileSync(
    join(root, "node_modules/.bin/tsc"),
    ["-p", join(root, "tsconfig.build.json"), "--outDir", out],
    { stdio: "inherit" },
  )
  const missing: Array<string> = []
  for (const name of names) {
    const pkg = join(packagesDir, name)
    const dist = join(pkg, "dist")
    rmSync(dist, { recursive: true, force: true })
    cpSync(join(out, name, "src"), dist, { recursive: true })
    // Hand-written declarations (tsc does not copy them).
    for (const file of files(join(pkg, "src")))
      if (file.endsWith(".d.ts"))
        cpSync(file, join(dist, relative(join(pkg, "src"), file)))
    for (const file of files(dist)) if (file.endsWith(".d.ts")) relink(file)
    const manifest = JSON.parse(
      readFileSync(join(pkg, "package.json"), "utf8"),
    ) as {
      readonly publishConfig?: { readonly exports?: unknown }
    }
    const targets = (value: unknown): ReadonlyArray<string> =>
      typeof value === "string"
        ? [value]
        : typeof value === "object" && value !== null
          ? Object.values(value).flatMap(targets)
          : []
    const exported = targets(manifest.publishConfig?.exports)
    if (exported.length === 0)
      missing.push(`${name}: package.json has no publishConfig.exports`)
    for (const target of exported)
      if (!existsSync(join(pkg, target))) missing.push(`${name}: ${target}`)
  }
  if (missing.length > 0) {
    console.error(`built packages miss their exports:\n${missing.join("\n")}`)
    process.exitCode = 1
  } else console.log(`built ${names.length} packages into packages/*/dist.`)
} finally {
  rmSync(out, { recursive: true, force: true })
}
