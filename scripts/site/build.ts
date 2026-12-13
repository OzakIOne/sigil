/**
 * Builds the website (GitHub Pages) into `site/`: every doc rendered with one
 * style, the DX page, and the same apps side by side in four stacks, read
 * from bench/vs. `.md` links become page links; links to code go to GitHub.
 *
 * Usage: nix develop -c pnpm site   (then open site/index.html)
 */
import { marked, type Tokens } from "marked"
import { createHighlighter } from "shiki"

const fs = process.getBuiltinModule("node:fs")
const path = process.getBuiltinModule("node:path")

const root = path.resolve(import.meta.dirname, "../..")
const out = path.join(root, "site")
const repo = "https://github.com/neolectron/sigil"

/** Where a markdown file of the repo lands on the site, or undefined if it is not published. */
const pageOf = (file: string): string | undefined => {
  if (file === "README.md") return "index.html"
  if (!file.startsWith("docs/") || !file.endsWith(".md")) return undefined
  return file
    .slice("docs/".length)
    .replace(/(^|\/)README\.md$/, "$1index.html")
    .replace(/\.md$/, ".html")
}

/**
 * Syntax colours are computed here, at build time, with Shiki (VS Code's
 * grammars): pages ship coloured spans and no highlighting JavaScript. Both
 * themes are emitted as CSS variables; `prefers-color-scheme` picks one.
 */
const languages = [
  "ts",
  "tsx",
  "js",
  "jsx",
  "sh",
  "json",
  "yaml",
  "html",
  "css",
]
const highlighter = await createHighlighter({
  themes: ["github-light", "github-dark"],
  langs: languages,
})
const highlight = (code: string, lang: string | undefined): string =>
  highlighter.codeToHtml(code, {
    lang: lang !== undefined && languages.includes(lang) ? lang : "text",
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: false,
  })

const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8")
const list = (dir: string) =>
  fs
    .readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => `${dir}/${f}`)

const docs = [
  "README.md",
  ...list("docs"),
  ...list("docs/guide"),
  ...list("docs/adapters"),
  ...list("docs/research"),
]

const nav: ReadonlyArray<readonly [string, string]> = [
  ["index.html", "Home"],
  ["guide/index.html", "Guide"],
  ["comparison.html", "Comparison"],
  ["code.html", "Code side by side"],
  ["dx.html", "DX"],
  ["vs-effect-ui.html", "vs effect/ui"],
  ["performance.html", "Performance"],
  ["glossary.html", "Glossary"],
  ["design.html", "Design"],
]

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[#a-z0-9]+;/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-")

const css = `
:root { color-scheme: light dark; --bg:#fbfbfa; --fg:#1d1d1f; --muted:#6b6b70; --panel:#ffffff; --line:#e3e3e6;
  --accent:#6d4bd8; --code:#f3f2f7;
  --sigil:#6d4bd8; --effect-ui:#1f8a70; --react:#e0812a; --solid:#3a74c9; }
@media (prefers-color-scheme: dark) { :root { --bg:#141416; --fg:#ececef; --muted:#a0a0a8; --panel:#1d1d21;
  --line:#2f2f35; --accent:#9c80ff; --code:#232329;
  --sigil:#9c80ff; --effect-ui:#45c39f; --react:#f3a35a; --solid:#6fa2ee; } }
* { box-sizing:border-box }
body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif }
.site-nav { position:sticky; top:0; z-index:10; display:flex; gap:4px; align-items:center; overflow-x:auto;
  padding:8px 16px; background:var(--panel); border-bottom:1px solid var(--line); white-space:nowrap }
.site-nav .brand { font-weight:700; margin-right:12px; color:var(--accent) }
.site-nav a { color:var(--fg); text-decoration:none; padding:4px 10px; border-radius:6px; font-size:14px }
.site-nav a:hover, .site-nav a[aria-current] { background:var(--code) }
.site-nav .gh { margin-left:auto }
article { max-width:980px; margin:0 auto; padding:28px 20px 64px }
article.wide { max-width:1500px }
h1 { font-size:28px; line-height:1.25 } h2 { font-size:21px; margin-top:36px } h3 { font-size:17px }
a { color:var(--accent) }
code { font:13px/1.5 ui-monospace, "SF Mono", Menlo, monospace; background:var(--code); padding:1px 4px; border-radius:4px }
pre { background:var(--code); border:1px solid var(--line); border-radius:10px; padding:12px 14px; overflow-x:auto }
.shiki, .shiki span { color:var(--shiki-light) }
@media (prefers-color-scheme: dark) { .shiki, .shiki span { color:var(--shiki-dark) } }
pre code { background:none; padding:0 }
table { border-collapse:collapse; display:block; overflow-x:auto; font-size:13.5px; margin:12px 0 }
th, td { padding:7px 10px; border:1px solid var(--line); text-align:left; vertical-align:top }
thead th { background:var(--panel) }
blockquote { margin:12px 0; padding:2px 14px; border-left:4px solid var(--accent); color:var(--muted) }
.muted { color:var(--muted) }
:root { --good:#d9f2e1; --good-fg:#11633a; --ok:#fbf1d4; --ok-fg:#7a5a00; --bad:#fbe0df; --bad-fg:#9d2620 }
@media (prefers-color-scheme: dark) { :root { --good:#16382a; --good-fg:#8fe0b2; --ok:#3a3114; --ok-fg:#f0d27a;
  --bad:#43201f; --bad-fg:#ffaaa3 } }
.g-good { background:var(--good); color:var(--good-fg) } .g-ok { background:var(--ok); color:var(--ok-fg) }
.g-bad { background:var(--bad); color:var(--bad-fg) }
.tally { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px; margin:16px 0 8px }
.tally div { background:var(--panel); border:1px solid var(--line); border-top:4px solid var(--c); border-radius:10px; padding:10px 12px }
.tally strong { display:block; font-size:16px } .tally .win { color:var(--good-fg); font-weight:600 }
.tally .lose { color:var(--bad-fg); font-weight:600 }
.legend { font-size:13px; color:var(--muted) } .legend span { padding:2px 8px; border-radius:6px; margin-right:4px }
@media (max-width:700px) { .tally { grid-template-columns:repeat(2, minmax(0,1fr)) } }
.cards { display:grid; grid-template-columns:repeat(auto-fill, minmax(230px, 1fr)); gap:12px; margin:20px 0 }
.cards a { display:block; padding:14px; background:var(--panel); border:1px solid var(--line); border-radius:10px;
  color:var(--fg); text-decoration:none }
.cards a:hover { border-color:var(--accent) } .cards b { display:block; color:var(--accent) }
.tabs { display:flex; gap:6px; flex-wrap:wrap; margin:16px 0 }
.tabs button { font:inherit; padding:6px 12px; border-radius:8px; border:1px solid var(--line); background:var(--panel);
  color:var(--fg); cursor:pointer }
.tabs button[aria-pressed="true"] { border-color:var(--accent); color:var(--accent); font-weight:600 }
.controls { position:sticky; top:41px; z-index:5; background:var(--bg); padding:10px 0; margin:0 0 8px;
  border-bottom:1px solid var(--line) }
.controls .tabs { margin:0 0 6px }
.pair { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:16px; align-items:start }
.pane { min-width:0 }
.picker { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px }
.picker button { font:inherit; font-size:13px; padding:5px 10px; border-radius:8px; cursor:pointer;
  border:1px solid var(--line); border-left:4px solid var(--c); background:var(--panel); color:var(--fg) }
.picker button small { color:var(--muted) }
.picker button[aria-pressed="true"] { background:var(--code); border-color:var(--c); font-weight:600 }
.pane .meta { font-size:13px; color:var(--muted); margin:0 0 6px }
.pane pre { margin:0; font-size:13px; line-height:1.55; tab-size:2; border-top:4px solid var(--c) }
.pane pre code { counter-reset:line }
.pane pre .line::before { counter-increment:line; content:counter(line); display:inline-block; width:2.2em;
  margin-right:1em; text-align:right; color:var(--muted); opacity:.6; user-select:none }
@media (max-width:900px) { .pair { grid-template-columns:minmax(0,1fr) } .controls { position:static } }
`

const shell = (
  page: string,
  title: string,
  body: string,
  options: { readonly wide?: boolean; readonly head?: string } = {},
) => {
  const up = "../".repeat(page.split("/").length - 1)
  const links = nav
    .map(
      ([href, label]) =>
        `<a href="${up}${href}"${href === page ? ' aria-current="page"' : ""}>${label}</a>`,
    )
    .join("")
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · sigil</title>
<style>${css}</style>
${options.head ?? ""}
</head>
<body>
<nav class="site-nav"><span class="brand">sigil</span>${links}<a class="gh" href="${repo}">GitHub</a></nav>
<article${options.wide === true ? ' class="wide"' : ""}>
${body}
</article>
</body>
</html>
`
}

/**
 * Grading for comparison tables: every stack column of a measured row gets
 * good (best, or within 10% of it: smaller gaps are noise), bad (worst) or
 * ok. Numbers are lower-is-better (ms, kB, MB, lines, re-runs); a range
 * counts as its midpoint. Text cells are graded by what they say.
 */
type Grade = "good" | "ok" | "bad" | "none"
const stackOf = (header: string): string | undefined =>
  /sigil/i.test(header)
    ? "sigil"
    : /effect\/ui/i.test(header)
      ? "effect-ui"
      : /react/i.test(header)
        ? "react"
        : /solid/i.test(header)
          ? "solid"
          : undefined
const plain = (text: string) => text.replace(/[*`]/g, "").trim()
const numberOf = (text: string): number | undefined => {
  const match =
    /(\d{1,3}(?: \d{3})+|\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?/.exec(
      plain(text),
    )
  if (match === null) return undefined
  const low = Number(match[1]!.replace(/ /g, ""))
  return match[2] === undefined ? low : (low + Number(match[2])) / 2
}
const wordGrade = (text: string): Grade => {
  const t = plain(text).toLowerCase()
  const good = /\b(caught|prevented|fetches)\b/.test(t)
  const bad = /\b(compiles|nothing|throws|undefined)\b/.test(t)
  return good && bad ? "ok" : good ? "good" : bad ? "bad" : "none"
}
const gradeRow = (cells: ReadonlyArray<string>): Array<Grade> => {
  const numbers = cells.map(numberOf)
  if (numbers.some((n) => n === undefined)) return cells.map(wordGrade)
  const values = numbers as Array<number>
  const best = Math.min(...values)
  const worst = Math.max(...values)
  return values.map((v) =>
    v <= best * 1.1 + 1e-9 ? "good" : v === worst ? "bad" : "ok",
  )
}
const stackLabels: Record<string, string> = {
  sigil: "sigil",
  "effect-ui": "effect/ui",
  react: "TanStack + React",
  solid: "Solid 2",
}

/**
 * Mermaid ends a statement at `;`, so a `;` inside a message or label breaks
 * the diagram in the browser ("Syntax error in text"). Caught here instead.
 */
const mermaidChecked = (file: string, text: string): string => {
  const line = text.split("\n").find((l) => l.includes(";"))
  if (line !== undefined)
    throw new Error(
      `${file}: a mermaid diagram contains ";", which mermaid reads as the end of a statement: "${line.trim()}". Use "," instead`,
    )
  return text
}

/** Renders one markdown file, rewriting its relative links for the site. */
const renderDoc = (file: string, graded = false): string => {
  const page = pageOf(file)!
  const dir = path.posix.dirname(file)
  const pageDir = path.posix.dirname(page)
  const renderer = new marked.Renderer()
  renderer.heading = function ({ tokens, depth }: Tokens.Heading) {
    const inner = this.parser.parseInline(tokens)
    return `<h${depth} id="${slug(inner)}">${inner}</h${depth}>\n`
  }
  renderer.link = function ({ href, title, tokens }: Tokens.Link) {
    const text = this.parser.parseInline(tokens)
    let target = href
    if (!/^[a-z]+:|^#/.test(href)) {
      const [file, hash] = href.split("#")
      const resolved = path.posix.normalize(path.posix.join(dir, file!))
      const published = file === "" ? page : pageOf(resolved)
      target =
        published === undefined
          ? `${repo}/blob/main/${resolved.replace(/\/$/, "")}${hash === undefined ? "" : `#${hash}`}`
          : `${path.posix.relative(pageDir, published) || path.posix.basename(published)}${hash === undefined ? "" : `#${hash}`}`
    }
    return `<a href="${target}"${title ? ` title="${escape(title)}"` : ""}>${text}</a>`
  }
  let legendShown = false
  if (graded)
    renderer.table = function ({ header, rows }: Tokens.Table) {
      const first = plain(header[0]?.text ?? "")
      const measured = !/not measured|^from$|^document$/i.test(first)
      // Stack columns, grouped so that e.g. the "×4 CPU" columns are graded among themselves.
      const groups = new Map<string, Array<number>>()
      header.forEach((cell, i) => {
        if (i === 0 || stackOf(cell.text) === undefined) return
        const key = /×/.test(cell.text) ? "x" : "base"
        groups.set(key, [...(groups.get(key) ?? []), i])
      })
      const tally = new Map<string, { good: number; bad: number }>()
      let counted = 0
      // Tables without stack columns (performance.md): before/after or variant
      // columns are graded per row, and "Build" tables per pair of rows with
      // the same load. A vanilla column is the reference, never graded.
      // A single "stack" column (e.g. "with @sigil/vite") has nothing to rank against.
      if ([...groups.values()].flat().length < 2) groups.clear()
      const contenders = header
        .map((cell, i) => i)
        .filter((i) => i > 0 && !/vanilla/i.test(header[i]!.text))
      const rowWise =
        measured &&
        groups.size === 0 &&
        contenders.length >= 2 &&
        rows.every((row) =>
          contenders.every((i) => numberOf(row[i]?.text ?? "") !== undefined),
        )
      if (rowWise) groups.set("row", contenders)
      const pairGrades = new Map<string, Grade>()
      if (measured && groups.size === 0 && first === "Build") {
        const byLoad = new Map<string, Array<number>>()
        rows.forEach((row, r) =>
          byLoad.set(row[1]!.text, [...(byLoad.get(row[1]!.text) ?? []), r]),
        )
        for (const members of byLoad.values())
          for (let i = 2; i < header.length; i++) {
            const cells = members.map((r) => rows[r]![i]?.text ?? "")
            if (cells.some((c) => numberOf(c) === undefined)) continue
            gradeRow(cells).forEach((g, k) =>
              pairGrades.set(`${members[k]}:${i}`, g),
            )
          }
      }
      const graded = rowWise || pairGrades.size > 0
      const body = rows
        .map((row, r) => {
          const grades = new Map<number, Grade>()
          for (let i = 0; i < row.length; i++) {
            const g = pairGrades.get(`${r}:${i}`)
            if (g !== undefined) grades.set(i, g)
          }
          if (measured)
            for (const columns of groups.values()) {
              const g = gradeRow(columns.map((i) => row[i]?.text ?? ""))
              columns.forEach((i, k) => grades.set(i, g[k]!))
            }
          const distinct = new Set(
            [...grades]
              .filter(([i]) => !/×/.test(header[i]!.text))
              .map(([, g]) => g),
          )
          if (distinct.size > 1) counted++
          return `<tr>${row
            .map((cell, i) => {
              const grade = grades.get(i) ?? "none"
              const stack = stackOf(header[i]!.text)
              if (
                distinct.size > 1 &&
                stack !== undefined &&
                grade !== "none" &&
                !/×/.test(header[i]!.text)
              ) {
                const t = tally.get(stack) ?? { good: 0, bad: 0 }
                if (grade === "good") t.good++
                if (grade === "bad") t.bad++
                tally.set(stack, t)
              }
              const tag = i === 0 ? "th" : "td"
              return `<${tag}${grade === "none" ? "" : ` class="g-${grade}"`}>${this.parser.parseInline(cell.tokens)}</${tag}>`
            })
            .join("")}</tr>`
        })
        .join("\n")
      const head = `<thead><tr>${header.map((cell) => `<th>${this.parser.parseInline(cell.tokens)}</th>`).join("")}</tr></thead>`
      const scoreboard =
        first === "Metric" && tally.size > 0
          ? `<div class="tally">${[...tally]
              .map(
                ([stack, t]) =>
                  `<div style="--c:var(--${stack})"><strong>${stackLabels[stack]}</strong><span class="win">${t.good} best</span> · <span class="lose">${t.bad} worst</span></div>`,
              )
              .join(
                "",
              )}</div><p class="legend"><span class="g-good">best, or within 10% of it</span> <span class="g-ok">in between</span> <span class="g-bad">worst</span> Lower is better for every number. Counted over the ${counted} rows below where the stacks differ.</p>`
          : graded && !legendShown
            ? ((legendShown = true),
              `<p class="legend"><span class="g-good">best, or within 10% of it</span> <span class="g-ok">in between</span> <span class="g-bad">worst</span> Lower is better for every number; vanilla is the reference and is not ranked.</p>`)
            : ""
      return `${scoreboard}<table>${head}<tbody>${body}</tbody></table>\n`
    }
  renderer.code = ({ text, lang }: Tokens.Code) =>
    lang === "mermaid"
      ? `<pre class="mermaid">${escape(mermaidChecked(file, text))}</pre>`
      : highlight(text, lang?.split(/\s/)[0])
  return marked.parse(read(file), { renderer, gfm: true, async: false })
}

const write = (page: string, html: string) => {
  const file = path.join(out, page)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, html)
}

fs.rmSync(out, { recursive: true, force: true })

const mermaid = `<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
mermaid.initialize({ startOnLoad: true, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "default" })</script>`

const cards = `<div class="cards">
<a href="comparison.html"><b>Comparison</b>sigil, effect/ui, TanStack + React and Solid 2, measured on the same apps.</a>
<a href="code.html"><b>Code side by side</b>The same counter, todo list and router app in the four stacks.</a>
<a href="dx.html"><b>Developer experience</b>Feedback loop, error messages, observability, testability.</a>
<a href="guide/index.html"><b>Guide</b>One short page per concept; every snippet runs as a test.</a>
</div>`

for (const file of docs) {
  const page = pageOf(file)!
  const body = renderDoc(
    file,
    file === "docs/comparison.md" || file === "docs/performance.md",
  )
  const title = /^# (.+)$/m.exec(read(file))?.[1] ?? "sigil"
  const html =
    file === "README.md" ? body.replace(/(<\/ul>)/, `$1\n${cards}`) : body
  write(
    page,
    shell(page, title, html, {
      head: body.includes('class="mermaid"') ? mermaid : "",
    }),
  )
}

// The DX page is self-contained; give it the site's navigation bar.
const dx = read("docs/dx.html")
const dxNav = shell("dx.html", "", "").match(
  /<nav class="site-nav">[\s\S]*?<\/nav>/,
)![0]
const navCss = (css.match(/\.site-nav[^{]*\{[^}]*\}/g) ?? []).join("\n")
write(
  "dx.html",
  dx
    .replace("</style>", `${navCss}\n</style>`)
    .replace("<body>", `<body>\n${dxNav}`),
)

// The same apps in four stacks, read from bench/vs.
const stacks = [
  ["sigil", "sigil", ".sigil.ts"],
  ["effect-ui", "effect/ui", ".effectui.ts"],
  ["react", "TanStack Router + React", ".react.ts"],
  ["solid", "Solid 2", ".solid.tsx"],
] as const
const apps = [
  ["counter", "Counter", "A button that counts its clicks."],
  [
    "todo",
    "Todo list + form",
    "A list with a form that adds items and a toggle per item.",
  ],
  [
    "router",
    "Two routes",
    "A list route and an item route with typed params, a loader and links.",
  ],
  [
    "granularity",
    "Counter beside 1000 rows",
    "The granularity benchmark page: one click, one text node.",
  ],
] as const
const sources = apps.map(([app]) =>
  stacks.map(([id, label, ext]) => {
    const file = `bench/vs/${app}${ext}`
    const source = read(file)
    return {
      app,
      id,
      label,
      file,
      lines: source.trimEnd().split("\n").length,
      html: highlight(source.trimEnd(), ext.endsWith(".tsx") ? "tsx" : "ts"),
    }
  }),
)
const blocks = sources
  .flat()
  .map(
    (s) =>
      `<template data-app="${s.app}" data-stack="${s.id}"><p class="meta">${s.lines} lines · <a href="${repo}/blob/main/${s.file}">${s.file}</a></p>${s.html}</template>`,
  )
  .join("\n")
const picker = (side: string) =>
  `<div class="picker" role="group" aria-label="${side} stack">${stacks
    .map(
      ([id, label]) =>
        `<button type="button" data-stack="${id}" style="--c:var(--${id})">${label} <small data-lines="${id}"></small></button>`,
    )
    .join("")}</div>`
const pane = (side: string) =>
  `<section class="pane" data-side="${side}">${picker(side)}<div class="body"></div></section>`
const appTabs = apps
  .map(
    ([app, label]) =>
      `<button type="button" data-app="${app}">${label}</button>`,
  )
  .join("")
const lineCounts = Object.fromEntries(
  sources.map((row) => [
    row[0]!.app,
    Object.fromEntries(row.map((s) => [s.id, s.lines])),
  ]),
)
const descriptions = Object.fromEntries(apps.map(([app, , d]) => [app, d]))
write(
  "code.html",
  shell(
    "code.html",
    "Code side by side",
    `<h1>The same apps, side by side</h1>
<p class="muted">Written the idiomatic way in each stack. These are the files the <a href="comparison.html">comparison</a> measures (bundle size, startup, granularity), so they are kept compiling and running. Pick an app, then the two stacks to compare; the URL keeps your choice.</p>
<div class="controls"><div class="tabs" role="group" aria-label="App">${appTabs}</div><p class="muted" id="description"></p></div>
<div class="pair">${pane("left")}${pane("right")}</div>
${blocks}
<script>
const lines = ${JSON.stringify(lineCounts)}
const descriptions = ${JSON.stringify(descriptions)}
const state = { app: "counter", left: "sigil", right: "effect-ui" }
const [app, left, right] = location.hash.slice(1).split("/")
if (app in lines) state.app = app
if (left in lines.counter) state.left = left
if (right in lines.counter) state.right = right
const show = () => {
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-pressed", String(b.dataset.app === state.app))
  document.getElementById("description").textContent = descriptions[state.app]
  for (const pane of document.querySelectorAll(".pane")) {
    const stack = state[pane.dataset.side]
    for (const b of pane.querySelectorAll(".picker button")) b.setAttribute("aria-pressed", String(b.dataset.stack === stack))
    for (const small of pane.querySelectorAll("[data-lines]")) small.textContent = lines[state.app][small.dataset.lines] + " lines"
    pane.style.setProperty("--c", "var(--" + stack + ")")
    const template = document.querySelector('template[data-app="' + state.app + '"][data-stack="' + stack + '"]')
    pane.querySelector(".body").replaceChildren(template.content.cloneNode(true))
  }
  history.replaceState(null, "", "#" + [state.app, state.left, state.right].join("/"))
}
for (const b of document.querySelectorAll(".tabs button"))
  b.addEventListener("click", () => { state.app = b.dataset.app; show() })
for (const pane of document.querySelectorAll(".pane"))
  for (const b of pane.querySelectorAll(".picker button"))
    b.addEventListener("click", () => { state[pane.dataset.side] = b.dataset.stack; show() })
show()
</script>`,
    { wide: true },
  ),
)

fs.writeFileSync(path.join(out, ".nojekyll"), "")
console.log(`wrote ${docs.length + 2} pages to site/`)
