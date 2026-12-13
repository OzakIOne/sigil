/**
 * Measures the developer experience of sigil, effect/ui, TanStack Router +
 * React and Solid 2 on the same small app (scripts/dx/apps/*: a routed page
 * with loader data, a counter and a dialog) and on six common mistakes
 * (scripts/dx/probes). Writes scripts/dx/results.json; HMR comes from
 * scripts/dx/hmr.ts and is kept. Facts read from docs rather than measured
 * are marked `measured: false`.
 *
 * Usage: nix develop -c node scripts/dx/measure.ts [--baseline]
 *   --baseline also stores sigil's error messages as `errorsBefore`, to show a fix.
 */
const { execFileSync, spawnSync } =
  process.getBuiltinModule("node:child_process")
const fs = process.getBuiltinModule("node:fs")
const os = process.getBuiltinModule("node:os")
const path = process.getBuiltinModule("node:path")

const dir = import.meta.dirname
const root = path.resolve(dir, "../..")
const stacks = ["sigil", "effect-ui", "react", "solid"] as const
type Stack = (typeof stacks)[number]
const tsc = path.join(root, "node_modules/.bin/tsc")

const pkgDir = (name: string): string => {
  const candidates = [
    path.join(root, "node_modules", name),
    path.join(root, "packages", name.replace(/^@sigil\//, "")),
  ]
  for (const candidate of candidates)
    if (fs.existsSync(candidate)) return fs.realpathSync(candidate)
  const store = path.join(root, "node_modules/.pnpm")
  const entry = fs
    .readdirSync(store)
    .find((d) => d.startsWith(`${name.replace("/", "+")}@`))
  if (entry === undefined) throw new Error(`cannot find ${name}`)
  return path.join(store, entry, "node_modules", name)
}

const tokenCount = (source: string): number =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
    .match(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[A-Za-z_$][\w$]*|\d[\d_.]*|=>|\.\.\.|[!=]==?|&&|\|\||\?\?|\S/g,
    )?.length ?? 0

// 1. Docs shipped for agents in node_modules (or the package folder for sigil).
const agentDocGlobs: Record<Stack, ReadonlyArray<[string, string]>> = {
  sigil: [["sigil", "{AGENTS.md,CLAUDE.md,llms*.txt,LLMS.md,README.md}"]],
  "effect-ui": [
    ["effect", "AGENTS.md"],
    ["effect", "ai-docs/src/90_ui/**/*.{md,ts}"],
  ],
  react: [
    ["react", "README.md"],
    ["@tanstack/react-router", "{README.md,skills/**/*.md}"],
    ["@tanstack/router-core", "skills/**/*.md"],
  ],
  solid: [
    ["solid-js", "{README.md,CHEATSHEET.md,skills/**/*.md}"],
    ["@solidjs/web", "{README.md,skills/**/*.md}"],
    ["@solidjs/router", "README.md"],
  ],
}
const agentDocs = Object.fromEntries(
  stacks.map((stack) => {
    const files = agentDocGlobs[stack].flatMap(([pkg, pattern]) => {
      const base = pkgDir(pkg)
      return fs.globSync(pattern, { cwd: base }).map((file) => ({
        pkg,
        file,
        bytes: fs.statSync(path.join(base, file)).size,
      }))
    })
    const bytes = files.reduce((sum, f) => sum + f.bytes, 0)
    return [
      stack,
      {
        files: files.length,
        bytes,
        tokens: Math.round(bytes / 4),
        agentFile: files.some((f) =>
          /AGENTS|llms|LLMS|SKILL|CHEATSHEET/.test(f.file),
        ),
        list: files.map((f) => `${f.pkg}/${f.file}`),
      },
    ]
  }),
)

// 2. Runtime exports of each package a stack's app imports (namespaces expanded one level).
const surfacePackages: Record<Stack, ReadonlyArray<string>> = {
  sigil: [
    "sigil/signal",
    "sigil/dom",
    "sigil/router",
    "sigil/machine",
    "@sigil/kit",
  ],
  "effect-ui": ["effect/ui", "effect/ui/html", "effect/ui/kit"],
  react: ["react", "react-dom/client", "@tanstack/react-router"],
  solid: ["solid-js", "@solidjs/web", "@solidjs/router"],
}
const surfaceScript = `
const specs = JSON.parse(process.argv[1])
const out = {}
for (const spec of specs) {
  const mod = await import(spec)
  const names = Object.keys(mod).filter((k) => k !== "default")
  let members = 0
  for (const name of names) {
    const value = mod[name]
    members += value && Object.prototype.toString.call(value) === "[object Module]" ? Object.keys(value).length : 1
  }
  out[spec] = { names: names.length, members }
}
console.log(JSON.stringify(out))
`
const apiSurface = Object.fromEntries(
  stacks.map((stack) => {
    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        surfaceScript,
        JSON.stringify(surfacePackages[stack]),
      ],
      { cwd: root, encoding: "utf8" },
    )
    const perPackage = JSON.parse(out) as Record<
      string,
      { names: number; members: number }
    >
    const values = Object.values(perPackage)
    return [
      stack,
      {
        perPackage,
        names: values.reduce((s, v) => s + v.names, 0),
        members: values.reduce((s, v) => s + v.members, 0),
      },
    ]
  }),
)

// 3. What the same app needs: files, tokens, framework names imported.
const app = Object.fromEntries(
  stacks.map((stack) => {
    const appDir = path.join(dir, "apps", stack)
    const files = fs
      .globSync("*.{ts,tsx}", { cwd: appDir })
      .filter((f) => f !== "vite.config.ts")
    const names = new Set<string>()
    let tokens = 0
    let lines = 0
    for (const file of files) {
      const source = fs.readFileSync(path.join(appDir, file), "utf8")
      tokens += tokenCount(source)
      lines += source.split("\n").filter((l) => l.trim() !== "").length
      for (const m of source.matchAll(
        /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^".][^"]*)"/g,
      ))
        for (const name of m[1]!
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean))
          names.add(`${m[2]}:${name.replace(/^type\s+/, "")}`)
    }
    return [
      stack,
      {
        files: files.length,
        lines,
        tokens,
        imported: names.size,
        names: [...names].sort(),
      },
    ]
  }),
)

// 4. Type-check time of the app (TypeScript 7, Effect plugin off for every stack).
const median = (xs: Array<number>): number =>
  xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!
const typecheck = Object.fromEntries(
  stacks.map((stack) => {
    const runs: Array<number> = []
    for (let i = 0; i < 7; i++) {
      const start = performance.now()
      const r = spawnSync(
        tsc,
        ["-p", path.join(dir, "apps", stack, "tsconfig.json")],
        { cwd: root },
      )
      runs.push(performance.now() - start)
      if (r.status !== 0)
        throw new Error(`${stack} app does not type-check:\n${r.stdout}`)
    }
    return [stack, { ms: Math.round(median(runs)), runs: runs.map(Math.round) }]
  }),
)

// 5. Six common mistakes: what the developer sees, its length, whether it names the fix.
const mistakes = [
  {
    id: "link-target",
    label: "Typo in a link's target route",
    fix: /did you mean/i,
  },
  {
    id: "data-field",
    label: "Typo in a loader data field",
    fix: /did you mean/i,
  },
  {
    id: "invalid-child",
    label: "Invalid child (div in ul)",
    fix: /"li"|\bli\b|<li>|cannot be a child/,
  },
  {
    id: "missing-service",
    label: "Service / context not provided",
    fix: /provide|provider|layer/i,
  },
  {
    id: "outside-route",
    label: "Route data read outside its route",
    fix: /inside|under|below|descendant|RouterView|move/i,
  },
  {
    id: "non-reactive",
    label: "Reactive value read once",
    fix: /tracking scope|accessor|peek|untrack|pass the signal|move it/i,
  },
] as const

const firstMessage = (text: string): string =>
  text
    .split(/\n\s+at /)[0]!
    .replace(/^\[[\d:.]+\] ERROR \(#\d+\): /, "")
    .trim()

const typeErrors: Record<string, Record<string, string>> = {}
for (const stack of stacks) {
  const r = spawnSync(
    tsc,
    [
      "-p",
      path.join(dir, "probes", stack, "tsconfig.json"),
      "--pretty",
      "false",
    ],
    {
      cwd: root,
      encoding: "utf8",
    },
  )
  typeErrors[stack] = {}
  for (const block of r.stdout.split(/\n(?=\S)/)) {
    const m =
      /probes\/[\w-]+\/([\w-]+)\.tsx?\(\d+,\d+\): error (TS\d+: [\s\S]*)/.exec(
        block,
      )
    if (m !== null && typeErrors[stack]![m[1]!] === undefined)
      typeErrors[stack]![m[1]!] = m[2]!.trim()
  }
}

const runtimeOut = path.join(os.tmpdir(), `dx-runtime-${process.pid}.jsonl`)
spawnSync(
  path.join(root, "node_modules/.bin/vitest"),
  ["run", "--config", path.join(dir, "vitest.config.ts")],
  {
    cwd: root,
    env: { ...process.env, DX_RUNTIME_OUT: runtimeOut },
    encoding: "utf8",
  },
)
const runtime = fs
  .readFileSync(runtimeOut, "utf8")
  .trim()
  .split("\n")
  .map(
    (line) =>
      JSON.parse(line) as {
        stack: Stack
        mistake: string
        thrown: Array<string>
        logged: Array<string>
        shown?: string
        updated?: boolean
      },
  )
fs.rmSync(runtimeOut)

const notApplicable: Partial<Record<Stack, Partial<Record<string, string>>>> = {
  "effect-ui": {
    "outside-route": "prevented by design: a page gets its route as props",
    "non-reactive": "prevented by design: view re-runs with the new Model",
  },
  react: {
    "non-reactive":
      "prevented by design: the component re-renders and reads again",
  },
}

const errors = Object.fromEntries(
  stacks.map((stack) => [
    stack,
    mistakes.map((mistake) => {
      const na = notApplicable[stack]?.[mistake.id]
      const typeError = typeErrors[stack]![mistake.id]
      const found = runtime.find(
        (r) => r.stack === stack && r.mistake === mistake.id,
      )
      // Solid's router logs `setLinkClaim` because the probe renders without JSX; it is not about the mistake.
      const run =
        found === undefined
          ? undefined
          : {
              ...found,
              logged: found.logged.filter((l) => !/^%o|setLinkClaim/.test(l)),
            }
      let detection: string
      let message = ""
      if (typeError !== undefined) {
        detection = "type error"
        message = typeError
      } else if (run !== undefined && run.thrown.length > 0) {
        detection = "runtime error"
        message = firstMessage(run.thrown[0]!)
      } else if (run !== undefined && run.logged.length > 0) {
        const shownOnPage =
          run.shown !== undefined && /error|failed/i.test(run.shown)
        detection = shownOnPage
          ? "runtime error"
          : /warn|STRICT/i.test(run.logged.join(" "))
            ? "dev warning"
            : "logged error"
        message = firstMessage(
          run.logged.find((l) => /Invariant|Error:|STRICT/.test(l)) ??
            run.logged[0]!,
        )
      } else if (na !== undefined) {
        detection = na.startsWith("prevented") ? "prevented" : "silent"
      } else if (run !== undefined) {
        detection = "silent"
      } else {
        detection = "not caught"
      }
      return {
        mistake: mistake.id,
        label: mistake.label,
        detection,
        message,
        length: message.length,
        namesFix: message !== "" && mistake.fix.test(message),
        linksDocs: /https?:\/\/|SKILL\.md|docs\//.test(message),
        note:
          na ??
          (run?.shown !== undefined
            ? `on screen: "${run.shown.slice(0, 80)}"`
            : ""),
      }
    }),
  ]),
)

// 6. Facts read from docs and package contents, not measured by a script.
const facts = {
  scaffold: {
    sigil: {
      measured: false,
      value: "none; copy examples/notes (~8 files)",
      steps: 6,
    },
    "effect-ui": {
      measured: false,
      value: "none documented; copy the guide fixtures",
      steps: 6,
    },
    react: {
      measured: false,
      value: "upstream CLI (create-tsrouter-app); not in the shipped docs",
      steps: 3,
    },
    solid: {
      measured: false,
      value: "upstream CLI (npm create solid); not in the shipped docs",
      steps: 3,
    },
  },
  devtools: {
    sigil: {
      measured: false,
      value:
        "sigil/devtools: event log with trace ids (navigations, loaders, transitions, diagnostics) served over MCP; no in-page inspector; coded runtime reports with a fix",
    },
    "effect-ui": {
      measured: false,
      value:
        "@effect/ui-devtools: in-page inspector + MCP server over the message log (separate package)",
    },
    react: {
      measured: false,
      value:
        "React DevTools; @tanstack/react-router-devtools (separate package)",
    },
    solid: {
      measured: false,
      value:
        "Solid devtools hook in the Vite plugin; coded dev diagnostics with doc links",
    },
  },
  testability: {
    sigil: {
      measured: false,
      value:
        "useMachine + select run without a DOM, simulate() for transitions, router with History.layerMemory and the tree host run without a DOM; loaders and tasks are Effects, so TestClock works",
    },
    "effect-ui": {
      measured: false,
      value:
        "Story drives update() with no runtime or DOM; Scene/Play on TestHost; TestClock in Plays",
    },
    react: {
      measured: false,
      value:
        "router.load() with memory history needs no DOM; components need a DOM (Testing Library not bundled); no TestClock",
    },
    solid: {
      measured: false,
      value:
        "createRoot runs signals without a DOM; components need a DOM; no TestClock",
    },
  },
  hmrNotes: {
    sigil: "no HMR handler: every component edit reloads the page",
    "effect-ui": "no HMR handler in effect/ui: full reload",
    react:
      "full reload here because @vitejs/plugin-react (Fast Refresh) is not installed; with it, state is kept (not measured)",
    solid:
      "hot swap without reload; the component's local signals restart. With `paths` imported from the router module (an import cycle) it fell back to a full reload",
  },
}

const file = path.join(dir, "results.json")
const previous = fs.existsSync(file)
  ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>)
  : {}
const results = {
  ...previous,
  measuredAt: new Date().toISOString().slice(0, 10),
  environment: {
    node: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model ?? "",
  },
  stacks: {
    sigil: "sigil (this repo)",
    "effect-ui": "effect/ui 4.2.0",
    react: "TanStack Router 1.171 + React 19",
    solid: "Solid 2.0 + @solidjs/router 2.0",
  },
  agentDocs,
  apiSurface,
  app,
  typecheck,
  errors,
  ...(process.argv.includes("--baseline")
    ? { errorsBefore: errors.sigil }
    : {}),
  facts,
}
fs.writeFileSync(file, JSON.stringify(results, null, 2) + "\n")
console.log(`wrote ${path.relative(root, file)}`)
