// A build script: Node's fs and child_process, outside Effect.
// @effect-diagnostics nodeBuiltinImport:skip-file
import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * The packages as an app outside the repo gets them: built (`pnpm build`'s
 * first step), packed with `pnpm pack` (so `publishConfig` and the
 * `workspace:*` rewrite apply), and installed from the tarballs into a new
 * project in a temporary directory. The project then
 *
 * - type-checks with tsc, `skipLibCheck` and the strictest options
 *   (`noPropertyAccessFromIndexSignature`, `exactOptionalPropertyTypes`…),
 *   importing every entry of every package;
 * - runs a counter with Node (happy-dom): click, and the text changes;
 * - runs `vite build` with Node, its `vite.config.ts` loading `@sigil/vite`
 *   with a css instance from `@sigil/design`, and its JSX through `@sigil/jsx`.
 *
 * The install needs the registry (or pnpm's store) for third-party packages.
 */
const root = new URL("..", import.meta.url).pathname
const packagesDir = join(root, "packages")
const run = (command: string, args: ReadonlyArray<string>, cwd: string) =>
  execFileSync(command, args, { cwd, stdio: "inherit" })

interface Manifest {
  readonly name: string
  readonly version: string
  readonly publishConfig?: { readonly exports?: Record<string, unknown> }
  readonly files?: ReadonlyArray<string>
  readonly devDependencies?: Record<string, string>
}
const read = (file: string): Manifest =>
  JSON.parse(readFileSync(file, "utf8")) as Manifest
const repo = read(join(root, "package.json"))
const version = (name: string) => {
  const found = repo.devDependencies?.[name]
  if (found === undefined) throw new Error(`the repo has no ${name}`)
  return found
}

run(process.execPath, [join(root, "scripts/build-packages.ts")], root)

const dir = mkdtempSync(join(tmpdir(), "sigil-consumer-"))
try {
  const tarballs = join(dir, "tarballs")
  mkdirSync(tarballs)
  const manifests = readdirSync(packagesDir)
    .filter((name) => existsSync(join(packagesDir, name, "package.json")))
    .map((name) => {
      const manifest = read(join(packagesDir, name, "package.json"))
      // `exports` point at `src/` inside the repo; git-hosted installs pack
      // only the `files` entries, so shipping `src` keeps that path working.
      if (
        manifest.files?.includes("src") !== true ||
        manifest.files.includes("dist") !== true
      )
        throw new Error(
          `${manifest.name}: package.json files must include both src and dist`,
        )
      run(
        "pnpm",
        ["pack", "--pack-destination", tarballs],
        join(packagesDir, name),
      )
      return manifest
    })
  const tarball = (manifest: Manifest) =>
    `file:${join(tarballs, `${manifest.name.replace("@", "").replace("/", "-")}-${manifest.version}.tgz`)}`

  const app = join(dir, "app")
  mkdirSync(join(app, "src"), { recursive: true })
  const write = (file: string, text: string) =>
    writeFileSync(join(app, file), text)
  write(
    "package.json",
    JSON.stringify(
      {
        name: "sigil-consumer",
        private: true,
        type: "module",
        dependencies: {
          ...Object.fromEntries(manifests.map((m) => [m.name, tarball(m)])),
          effect: version("effect"),
          "happy-dom": version("happy-dom"),
          react: version("react"),
          vite: version("vite"),
        },
      },
      null,
      2,
    ),
  )
  // The tarballs' dependencies on each other are versions no registry has: point them at the tarballs.
  write(
    "pnpm-workspace.yaml",
    [
      "overrides:",
      ...manifests.map((m) => `  "${m.name}": "${tarball(m)}"`),
      "",
    ].join("\n"),
  )
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        target: "es2024",
        lib: ["es2024", "DOM", "DOM.Iterable"],
        module: "esnext",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        noPropertyAccessFromIndexSignature: true,
        exactOptionalPropertyTypes: true,
        noUncheckedIndexedAccess: true,
        noImplicitOverride: true,
        allowImportingTsExtensions: true,
        verbatimModuleSyntax: true,
        jsx: "react-jsx",
        jsxImportSource: "@sigil/jsx",
        types: ["vite/client", "@sigil/vite/template"],
      },
      include: ["src", "vite.config.ts"],
    }),
  )
  // Every entry of every package, so each of their declarations loads.
  write(
    "src/entries.ts",
    manifests
      .flatMap((m) =>
        Object.entries(m.publishConfig?.exports ?? {}).flatMap(
          ([entry, target]) =>
            typeof target === "object" && target !== null && "default" in target
              ? [`${m.name}${entry.slice(1)}`]
              : [],
        ),
      )
      .map((specifier, i) => `export * as entry${i} from "${specifier}"\n`)
      .join(""),
  )
  write(
    "src/counter.ts",
    `import { Effect, Schema } from "effect"
import { h } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"
import { component } from "sigil/render"

export const counter = valueMachine({
  name: "counter",
  schema: Schema.Struct({ count: Schema.Number }),
  initial: { count: 0 },
  events: { Increment: {} },
  on: { Increment: (value) => ({ count: value.count + 1 }) },
})

export const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send.Increment() },
      "clicked ",
      handle.select((value) => value.count),
    )
  }),
)
`,
  )
  write(
    "src/smoke.ts",
    `import { Window } from "happy-dom"
const window = new Window()
Object.assign(globalThis, { window, document: window.document })
const { Effect } = await import("effect")
const { render } = await import("sigil/dom")
const { Counter } = await import("./counter.ts")

const container = document.createElement("div")
await Effect.runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      yield* render(Counter(), container)
      container.querySelector("button")!.click()
      if (container.textContent !== "clicked 1")
        throw new Error(\`the counter shows "\${container.textContent}"\`)
    }),
  ),
)
console.log("a counter from the tarballs counts in Node.")
`,
  )
  write(
    "src/App.tsx",
    `import { css } from "@sigil/design"
import { Counter } from "./counter.ts"

export const App = () => (
  <main class={css.class({ padding: "lg" })}>
    <Counter />
  </main>
)
`,
  )
  write(
    "src/main.ts",
    `import { Effect } from "effect"
import { render } from "sigil/dom"
import { App } from "./App.tsx"

Effect.runFork(
  Effect.scoped(
    Effect.andThen(render(App(), document.getElementById("app")!), Effect.never),
  ),
)
`,
  )
  write(
    "index.html",
    `<!doctype html>
<html><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>
`,
  )
  write(
    "vite.config.ts",
    `import { css } from "@sigil/design"
import { sigil } from "@sigil/vite"
import { defineConfig } from "vite"

export default defineConfig({ plugins: [sigil({ style: css })] })
`,
  )

  run("pnpm", ["install", "--prefer-offline"], app)
  run(join(root, "node_modules/.bin/tsc"), ["-p", "."], app)
  run(process.execPath, ["src/smoke.ts"], app)
  run(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build", "--logLevel", "warn"],
    app,
  )
  const assets = readdirSync(join(app, "dist/assets"))
  if (!assets.some((file) => file.endsWith(".css")))
    throw new Error(`vite build wrote no stylesheet: ${assets.join(", ")}`)
  console.log(
    "the packed packages install, type-check and build in an outside app.",
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
