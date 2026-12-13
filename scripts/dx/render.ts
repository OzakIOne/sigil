/**
 * Writes docs/dx.html from scripts/dx/results.json: a self-contained page
 * (inline CSS, JS and SVG, no network, light and dark) with the score table,
 * and charts of every measured number.
 *
 * Usage: nix develop -c pnpm dx   (after scripts/dx/measure.ts and hmr.ts)
 */
const fs = process.getBuiltinModule("node:fs")
const path = process.getBuiltinModule("node:path")

const dir = import.meta.dirname
const root = path.resolve(dir, "../..")
const results = JSON.parse(
  fs.readFileSync(path.join(dir, "results.json"), "utf8"),
) as Results

type Stack = "sigil" | "effect-ui" | "react" | "solid"
const stacks: ReadonlyArray<Stack> = ["sigil", "effect-ui", "react", "solid"]
type Grade = "good" | "ok" | "bad" | "na"
interface ErrorRow {
  readonly mistake: string
  readonly label: string
  readonly detection: string
  readonly message: string
  readonly length: number
  readonly namesFix: boolean
  readonly linksDocs: boolean
  readonly note: string
}
interface Results {
  readonly measuredAt: string
  readonly environment: { node: string; platform: string; cpu: string }
  readonly stacks: Record<Stack, string>
  readonly hmr: Record<
    Stack,
    { updateMs?: number; reloaded?: boolean; stateKept?: boolean }
  >
  readonly agentDocs: Record<
    Stack,
    { files: number; tokens: number; agentFile: boolean }
  >
  readonly apiSurface: Record<Stack, { names: number; members: number }>
  readonly app: Record<
    Stack,
    { files: number; lines: number; tokens: number; imported: number }
  >
  readonly typecheck: Record<Stack, { ms: number }>
  readonly errors: Record<Stack, ReadonlyArray<ErrorRow>>
  readonly facts: {
    scaffold: Record<Stack, { value: string; steps: number }>
    devtools: Record<Stack, { value: string }>
    testability: Record<Stack, { value: string }>
    hmrNotes: Record<Stack, string>
  }
}

const esc = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

const label: Record<Stack, string> = {
  sigil: "sigil",
  "effect-ui": "effect/ui",
  react: "TanStack + React",
  solid: "Solid 2",
}

/** Relative grades for a number: the best gets "good", 2× the best (or less than half of it) gets "bad". */
const gradeNumbers = (
  values: Record<Stack, number>,
  lowerIsBetter: boolean,
): Record<Stack, Grade> => {
  const xs = stacks.map((s) => values[s])
  const best = lowerIsBetter ? Math.min(...xs) : Math.max(...xs)
  return Object.fromEntries(
    stacks.map((s) => {
      const ratio = lowerIsBetter
        ? values[s] / Math.max(best, 1e-9)
        : best / Math.max(values[s], 1e-9)
      return [s, ratio <= 1.15 ? "good" : ratio >= 2 ? "bad" : "ok"]
    }),
  ) as Record<Stack, Grade>
}

interface Row {
  readonly aspect: string
  readonly measured: boolean
  readonly cells: Record<Stack, { text: string; grade: Grade }>
  readonly how: string
}

const numericRow = (
  aspect: string,
  how: string,
  values: Record<Stack, number>,
  format: (n: number, s: Stack) => string,
  lowerIsBetter = true,
): Row => {
  const grades = gradeNumbers(values, lowerIsBetter)
  return {
    aspect,
    how,
    measured: true,
    cells: Object.fromEntries(
      stacks.map((s) => [s, { text: format(values[s], s), grade: grades[s] }]),
    ) as Row["cells"],
  }
}

const per = <A>(f: (s: Stack) => A): Record<Stack, A> =>
  Object.fromEntries(stacks.map((s) => [s, f(s)])) as Record<Stack, A>

const count = (s: Stack, p: (e: ErrorRow) => boolean): number =>
  results.errors[s].filter(p).length
const silent = (e: ErrorRow) =>
  e.detection === "silent" || e.detection === "not caught"

const rows: ReadonlyArray<Row> = [
  {
    aspect: "Scaffold to first page",
    how: "read from docs (not measured)",
    measured: false,
    cells: per((s) => ({
      text: results.facts.scaffold[s].value,
      grade: results.facts.scaffold[s].steps <= 3 ? "good" : "bad",
    })),
  },
  {
    aspect: "HMR: edit a component",
    how: "hmr.ts: headless Chrome, edit NotePage text",
    measured: true,
    cells: per((s) => {
      const h = results.hmr[s]
      return {
        text: `${h.reloaded === true ? "full reload" : "hot swap"}, state ${h.stateKept === true ? "kept" : "lost"} (${h.updateMs ?? "?"} ms)`,
        grade:
          h.stateKept === true ? "good" : h.reloaded === true ? "bad" : "ok",
      }
    }),
  },
  numericRow(
    "Type-check the example app",
    "measure.ts: tsc 7, median of 7",
    per((s) => results.typecheck[s].ms),
    (n) => `${n} ms`,
  ),
  numericRow(
    "Framework names to learn for it",
    "measure.ts: distinct imported names",
    per((s) => results.app[s].imported),
    (n) => `${n}`,
  ),
  numericRow(
    "Mistakes caught before runtime (of 6)",
    "probes/<stack>/*: a tsc error, or the API makes the mistake impossible",
    per((s) =>
      count(
        s,
        (e) => e.detection === "type error" || e.detection === "prevented",
      ),
    ),
    (n) => `${n}`,
    false,
  ),
  numericRow(
    "Mistakes that fail silently (of 6)",
    "probes, tsc + vitest runtime probes",
    per((s) => count(s, silent)),
    (n) => `${n}`,
  ),
  numericRow(
    "Error messages that name the fix",
    "share of messages matching a fix pattern",
    per(
      (s) =>
        count(s, (e) => e.namesFix) /
        Math.max(
          1,
          count(s, (e) => e.message !== ""),
        ),
    ),
    (_, s) =>
      `${count(s, (e) => e.namesFix)} of ${count(s, (e) => e.message !== "")} messages${count(s, (e) => e.linksDocs) > 0 ? ", links docs" : ""}`,
    false,
  ),
  numericRow(
    "API surface (runtime exports)",
    "measure.ts: exports, namespaces expanded",
    per((s) => results.apiSurface[s].members),
    (n) => `${n}`,
  ),
  {
    aspect: "Devtools / inspection",
    how: "read from docs (not measured)",
    measured: false,
    cells: per((s) => ({
      text: results.facts.devtools[s].value,
      grade: results.facts.devtools[s].value === "none" ? "bad" : "ok",
    })),
  },
  {
    aspect: "Test logic without a DOM",
    how: "read from docs (not measured)",
    measured: false,
    cells: per((s) => ({
      text: results.facts.testability[s].value,
      grade: /TestClock works|TestClock in/.test(
        results.facts.testability[s].value,
      )
        ? "good"
        : "ok",
    })),
  },
]

// Charts: horizontal bars, one per stack.
const barChart = (
  title: string,
  unit: string,
  values: Record<Stack, number>,
  note = "",
): string => {
  const max = Math.max(...stacks.map((s) => values[s]), 1)
  const rowH = 26
  const width = 420
  const labelW = 120
  const bars = stacks
    .map((s, i) => {
      const w = Math.max(2, ((width - labelW - 70) * values[s]) / max)
      const y = 8 + i * rowH
      return `<text x="${labelW - 8}" y="${y + 15}" text-anchor="end" class="axis">${esc(label[s])}</text>
<rect x="${labelW}" y="${y + 3}" width="${w.toFixed(1)}" height="16" rx="3" class="bar bar-${s}"/>
<text x="${(labelW + w + 6).toFixed(1)}" y="${y + 15}" class="value">${values[s].toLocaleString("en")}${esc(unit)}</text>`
    })
    .join("\n")
  return `<figure class="chart"><figcaption>${esc(title)}</figcaption>
<svg viewBox="0 0 ${width} ${8 + stacks.length * rowH + 6}" role="img" aria-label="${esc(title)}">${bars}</svg>
${note === "" ? "" : `<p class="note">${esc(note)}</p>`}</figure>`
}

const detectionGrade = (d: string): Grade =>
  d === "type error" || d === "prevented"
    ? "good"
    : d === "runtime error" || d === "dev warning"
      ? "ok"
      : d === "logged error"
        ? "ok"
        : "bad"

const mistakes = results.errors.sigil.map((e) => ({
  id: e.mistake,
  label: e.label,
}))
const errorMatrix = `<table class="matrix"><thead><tr><th>Mistake</th>${stacks
  .map((s) => `<th>${esc(label[s])}</th>`)
  .join("")}</tr></thead><tbody>${mistakes
  .map(
    (m) =>
      `<tr><th>${esc(m.label)}</th>${stacks
        .map((s) => {
          const e = results.errors[s].find((x) => x.mistake === m.id)!
          const title = e.message !== "" ? e.message : e.note
          return `<td class="g-${detectionGrade(e.detection)}" title="${esc(title)}"><b>${esc(e.detection)}</b>${e.length > 0 ? `<span>${e.length} chars${e.namesFix ? " · names the fix" : ""}</span>` : e.note !== "" ? `<span>${esc(e.note.slice(0, 90))}</span>` : ""}</td>`
        })
        .join("")}</tr>`,
  )
  .join("")}</tbody></table>`

const cell = (c: { text: string; grade: Grade }) =>
  `<td class="g-${c.grade}">${esc(c.text)}</td>`
const scoreTable = `<table class="scores"><thead><tr><th>Aspect</th>${stacks
  .map((s) => `<th>${esc(label[s])}</th>`)
  .join("")}</tr></thead><tbody>${rows
  .map(
    (r) =>
      `<tr><th>${esc(r.aspect)}<small class="how">${esc(r.how)}</small></th>${stacks
        .map((s) => cell(r.cells[s]))
        .join("")}</tr>`,
  )
  .join("")}</tbody></table>`

const tally = per((s) => {
  const grades = rows.map((r) => r.cells[s].grade)
  return {
    good: grades.filter((g) => g === "good").length,
    bad: grades.filter((g) => g === "bad").length,
  }
})

const charts = [
  barChart(
    "Runtime exports to learn",
    "",
    per((s) => results.apiSurface[s].members),
  ),
  barChart(
    "Type-check time of the app",
    " ms",
    per((s) => results.typecheck[s].ms),
  ),
  barChart(
    "HMR: edit to visible update",
    " ms",
    per((s) => results.hmr[s].updateMs ?? 0),
    "Only Solid swaps without a reload; no stack kept the counter (React lacks @vitejs/plugin-react here).",
  ),
  barChart(
    "Mistakes caught before runtime (tsc or API design, of 6)",
    "",
    per((s) =>
      count(
        s,
        (e) => e.detection === "type error" || e.detection === "prevented",
      ),
    ),
  ),
].join("\n")

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Developer experience: sigil, effect/ui, TanStack Router + React, Solid 2</title>
<style>
:root { color-scheme: light dark; --bg:#fbfbfa; --fg:#1d1d1f; --muted:#6b6b70; --panel:#ffffff; --line:#e3e3e6;
  --good:#d9f2e1; --good-fg:#11633a; --ok:#fbf1d4; --ok-fg:#7a5a00; --bad:#fbe0df; --bad-fg:#9d2620; --na:#efeff1;
  --sigil:#6d4bd8; --effect-ui:#1f8a70; --react:#e0812a; --solid:#3a74c9; }
@media (prefers-color-scheme: dark) { :root { --bg:#141416; --fg:#ececef; --muted:#a0a0a8; --panel:#1d1d21; --line:#2f2f35;
  --good:#16382a; --good-fg:#8fe0b2; --ok:#3a3114; --ok-fg:#f0d27a; --bad:#43201f; --bad-fg:#ffaaa3; --na:#26262b;
  --sigil:#9c80ff; --effect-ui:#45c39f; --react:#f3a35a; --solid:#6fa2ee; } }
* { box-sizing: border-box }
body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif }
main { max-width:1180px; margin:0 auto; padding:32px 20px 64px }
h1 { font-size:26px; margin:0 0 4px } h2 { font-size:19px; margin:36px 0 10px }
.lead, .note, small, .how { color:var(--muted) }
.scroll { overflow-x:auto; border:1px solid var(--line); border-radius:10px; background:var(--panel) }
table { border-collapse:collapse; width:100%; font-size:13.5px }
th, td { padding:8px 10px; border-bottom:1px solid var(--line); text-align:left; vertical-align:top }
thead th { position:sticky; top:0; background:var(--panel); font-size:12.5px; text-transform:uppercase; letter-spacing:.03em; color:var(--muted) }
tbody th { font-weight:600; min-width:190px } tbody tr:last-child > * { border-bottom:0 }
.how { display:block; font-weight:400; font-size:12px }
.g-good { background:var(--good); color:var(--good-fg) } .g-ok { background:var(--ok); color:var(--ok-fg) }
.g-bad { background:var(--bad); color:var(--bad-fg) } .g-na { background:var(--na) }
.matrix td b { display:block; font-weight:600 } .matrix td span { display:block; font-size:12px; opacity:.85 }
.matrix code { font-size:12px; white-space:pre-wrap; word-break:break-word }
.tally { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px; margin:18px 0 }
.tally div { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:10px 12px; border-top:4px solid var(--c) }
.tally strong { display:block; font-size:15px }
.charts { display:grid; align-items:start; grid-template-columns:repeat(auto-fill, minmax(340px, 1fr)); gap:14px }
.chart { margin:0; background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:12px 14px }
figcaption { font-weight:600; margin-bottom:6px } .chart svg { width:100%; height:auto }
.axis, .value { fill:var(--fg); font-size:12px } .value { fill:var(--muted) }
.bar-sigil { fill:var(--sigil) } .bar-effect-ui { fill:var(--effect-ui) } .bar-react { fill:var(--react) } .bar-solid { fill:var(--solid) }
footer { margin-top:32px; color:var(--muted); font-size:13px }
@media (max-width:700px) { .tally { grid-template-columns:repeat(2, minmax(0,1fr)) } }
</style>
</head>
<body>
<main>
<h1>Developer experience</h1>
<p class="lead">Good DX means fast feedback anyone can read: errors that name the fix, behaviour that is observable and testable, so a change can be checked and iterated on quickly. sigil, ${esc(results.stacks["effect-ui"])}, ${esc(results.stacks.react)} and ${esc(results.stacks.solid)}, on the same small app (a routed page with loader data, a counter and a dialog) and six common mistakes. Generated by <code>scripts/dx/render.ts</code> from <code>scripts/dx/results.json</code>, measured ${esc(results.measuredAt)} (${esc(results.environment.cpu)}, Node ${esc(results.environment.node)}). Prose and caveats: <code>docs/dx.md</code>.</p>
<div class="tally">${stacks
  .map(
    (s) =>
      `<div style="--c:var(--${s})"><strong>${esc(label[s])}</strong>${tally[s].good} best-in-row · ${tally[s].bad} worst</div>`,
  )
  .join("")}</div>
<h2>Scores</h2>
<div class="scroll">${scoreTable}</div>
<p class="note">Green: best or within 15% of it. Red: worst by 2× or more, or missing. Numbers are relative to the four stacks, not absolute.</p>
<h2>Measured</h2>
<div class="charts">${charts}</div>
<h2>Six mistakes: what the developer sees</h2>
<div class="scroll">${errorMatrix}</div>
<p class="note">Hover a cell for the full message. "prevented": the API makes the mistake impossible to write.</p>
<footer>Rerun: <code>nix develop -c node scripts/dx/measure.ts</code>, the HMR commands in <code>scripts/dx/hmr.ts</code>, then <code>nix develop -c pnpm dx</code>.</footer>
</main>
</body>
</html>
`

fs.writeFileSync(path.join(root, "docs/dx.html"), html)
console.log("wrote docs/dx.html")
