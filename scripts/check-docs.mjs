// Keeps the docs honest:
// 1. every ```ts <file> block in docs/guide is copied from that file (whitespace and trailing commas ignored);
// 2. the errors table of packages/sigil/AGENTS.md is the one made from packages/sigil/src/diagnostics/codes.ts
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

const agentsFile = path.join(root, "packages/sigil/AGENTS.md")
const agents = fs.readFileSync(agentsFile, "utf8")
const cell = (text) => text.replace(/\|/g, "\\|")
const table = [
  "<!-- diagnostics: written by `node scripts/check-docs.mjs --write` from src/diagnostics/codes.ts -->",
  "",
  "<!-- prettier-ignore -->",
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
  // Compared without spaces and dashes, so a hand-made layout of the same cells passes.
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
console.log(
  "docs: snippets match their sources, the errors table matches its codes",
)
