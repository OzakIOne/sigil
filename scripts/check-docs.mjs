// Keeps the docs honest:
// 1. every ```ts <file> block in docs/guide is copied from that file (whitespace and trailing commas ignored);
// 2. retired words (docs/glossary.md, "Retired words") appear nowhere but the glossary and docs/research;
// 3. the errors table of packages/sigil/AGENTS.md is the one made from packages/sigil/src/diagnostics/codes.ts
//    (`node scripts/check-docs.mjs --write` writes it).
import fs from "node:fs"
import path from "node:path"
import * as diagnostics from "../packages/sigil/src/diagnostics/codes.ts"

const root = path.resolve(import.meta.dirname, "..")
const failures = []

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory())
      return ["node_modules", "dist", "research"].includes(entry.name)
        ? []
        : walk(full)
    return /\.(ts|tsx|md|css|html)$/.test(entry.name) ? [full] : []
  })

const normalize = (text) =>
  text.replace(/,(\s*[)\]}])/g, "$1").replace(/\s+/g, "")

for (const file of walk(path.join(root, "docs/guide")).filter((f) =>
  f.endsWith(".md"),
)) {
  const markdown = fs.readFileSync(file, "utf8")
  for (const match of markdown.matchAll(/```ts (\S+)\n([\s\S]*?)```/g)) {
    const source = path.resolve(path.dirname(file), match[1])
    if (!fs.existsSync(source)) {
      failures.push(
        `${path.relative(root, file)}: snippet source ${match[1]} does not exist`,
      )
    } else if (
      !normalize(fs.readFileSync(source, "utf8")).includes(normalize(match[2]))
    ) {
      const first = match[2].trim().split("\n")[0]
      failures.push(
        `${path.relative(root, file)}: block "${first}" is not in ${match[1]}; copy it from the file again`,
      )
    }
  }
}

const retired = [
  [/\brenderSync\b/, "renderUnsafe"],
  [
    /\b(?:startSync|startUnsafe)\b|\bMachine\.(?:transition|Actor|Elements|Handle|anatomy)\b/,
    "useMachine / Machine.spawn / simulate / Elements / Handle / anatomy",
  ],
  [
    /\breconcile:|\b(?:actor|handle|service|machine)\.setProps\b/,
    "a controlled prop that sends an event",
  ],
  [/\bmountScoped\b/, "mount"],
  [
    /import \{[^}]*\broot\b[^}]*\} from "(?:sigil\/signal|\.\.?\/(?:signal\/)?core\.ts)"/,
    "owner from sigil/signal",
  ],
  [
    /\b(?:contextKey|ContextKey|provideContext|readContext|injectionKey|InjectionKey)\b/,
    "provideService(view, Tag, service)",
  ],
  [
    /\b(?:useRouter|usePending)\(|<RouterProvider router=|\bRouterView\(\{ router/,
    "yield* Router / router.pending / provideService / RouterView()",
  ],
  [
    /\bHistory\.(?:browser|memory)\(/,
    "History.layerBrowser / History.layerMemory(url)",
  ],
  [
    /\bMachineScope\b|\bscope\.(?:id|element)\(/,
    "Machine.Elements / elements.id / elements.get",
  ],
  [
    /\bMachine\.Service\b|\b(?:handle|dialog|tabs|machine)\.service\b/,
    "Machine.Actor / .actor",
  ],
  [/\bTransitionCtx\b|\bCtx</, "StateArgs / TransitionArgs"],
  [/\bRouteApi\b/, "MatchHandle"],
  [/data-scope/, "data-component"],
  [/\buseService\b/, "`yield* Tag` in a component body"],
  [
    /\buseMatch\b/,
    "the match a page receives: Route.page(route, (match) => …)",
  ],
  [
    /(?<![.\w])fork\(|import \{[^}]*\bfork\b[^}]*\} from "sigil\/signal"/,
    "`yield* Effect.forkScoped(effect)` in a component body",
  ],
  [/\bServicesKey\b/, "the services in a view's type, View<Tag, R>"],
  [
    /(?<![.\w$])action\(|\bActionMode\b/,
    "a state's `.task` in a machine (docs/guide/02-effects.md)",
  ],
  [
    /(?<![.\w$])optimistic\(/,
    "machine state dropped by the failure event's transition",
  ],
  [
    /\b(?:taskMachine|TaskMachine|TaskState|TaskEvent)\b/,
    "valueMachine with run / WorkingValueMachine / ValueState / WorkEvent",
  ],
]
// App state is written by machines only: these names left `sigil/signal`. Imports span lines, so they are
// matched on the whole file.
const retiredImports = new Set([
  "signal",
  "batch",
  "Signal",
  "action",
  "ActionMode",
  "optimistic",
])
const signalImport =
  /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"sigil\/signal"/g
const sources = [
  "packages",
  "examples",
  "bench",
  "docs",
  "README.md",
  "AGENTS.md",
]
  .map((p) => path.join(root, p))
  .flatMap((p) => (fs.statSync(p).isDirectory() ? walk(p) : [p]))
  .filter((f) => !f.endsWith(path.join("docs", "glossary.md")))
for (const file of sources) {
  const text = fs.readFileSync(file, "utf8")
  for (const match of text.matchAll(signalImport)) {
    const names = match[1]
      .split(",")
      .map(
        (name) =>
          name
            .trim()
            .replace(/^type\s+/, "")
            .split(/\s+as\s+/)[0],
      )
      .filter((name) => retiredImports.has(name))
    if (names.length > 0)
      failures.push(
        `${path.relative(root, file)}:${text.slice(0, match.index).split("\n").length}: retired import ${names.join(", ")} from sigil/signal, use a machine's state with handle.select / handle.project (docs/glossary.md)`,
      )
  }
  const lines = text.split("\n")
  lines.forEach((line, i) => {
    for (const [pattern, replacement] of retired) {
      if (pattern.test(line))
        failures.push(
          `${path.relative(root, file)}:${i + 1}: retired word, use ${replacement} (docs/glossary.md)`,
        )
    }
  })
}

const agentsFile = path.join(root, "packages/sigil/AGENTS.md")
const agents = fs.readFileSync(agentsFile, "utf8")
const cell = (text) => text.replace(/\|/g, "\\|")
const table = [
  "<!-- diagnostics: written by `node scripts/check-docs.mjs --write` from src/diagnostics/codes.ts -->",
  "",
  "| Code | You see | What happened | Fix |",
  "| ---- | ------- | ------------- | --- |",
  ...Object.values(diagnostics)
    .filter((value) => typeof value === "object" && "code" in value)
    .map(
      (d) =>
        `| \`${d.code}\` (${d.kind}) | ${cell(d.shows)} | ${cell(d.what)} | ${cell(d.fix)} |`,
    ),
  "",
  "<!-- /diagnostics -->",
].join("\n")
const block = /<!-- diagnostics:[\s\S]*?<!-- \/diagnostics -->/
if (!block.test(agents)) {
  failures.push("packages/sigil/AGENTS.md: no <!-- diagnostics --> block")
} else if (process.argv.includes("--write")) {
  fs.writeFileSync(agentsFile, agents.replace(block, table))
} else if (
  // Prettier pads the table: compare without spaces and dashes.
  agents.match(block)[0].replace(/[\s-]+/g, "") !== table.replace(/[\s-]+/g, "")
) {
  failures.push(
    "packages/sigil/AGENTS.md: the errors table is not the one made from src/diagnostics/codes.ts; run `node scripts/check-docs.mjs --write`",
  )
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure)
  process.exit(1)
}
console.log("docs: snippets match their sources, no retired words")
