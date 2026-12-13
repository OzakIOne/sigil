/**
 * Server rendering of the same page (a header, 1000 static items and a
 * counter) to an HTML string in Node: sigil's `renderToString` and effect/ui's
 * `HtmlServer.renderToHtml`. Median of --runs renders after a warm-up.
 *
 * Usage: node bench/vs/ssr.ts [--runs=50]
 */
import { Effect } from "effect"
import { HtmlServer } from "effect/ui/html"
import { renderToString } from "sigil/tree"
import { pages as effectUi } from "./granularity.effectui.ts"
import { pages as sigil } from "./granularity.sigil.ts"

const runs = Number(
  process.argv.find((arg) => arg.startsWith("--runs="))?.slice(7) ?? 50,
)
const median = (xs: Array<number>) =>
  xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

const sigilTimes: Array<number> = []
let sigilHtml = ""
for (let i = 0; i < runs + 5; i++) {
  const start = performance.now()
  sigilHtml = await Effect.runPromise(renderToString(sigil["same"]!()))
  if (i >= 5) sigilTimes.push(performance.now() - start)
}

const effectTimes: Array<number> = []
let effectHtml = ""
for (let i = 0; i < runs + 5; i++) {
  const start = performance.now()
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(effectUi.same, {}),
  )
  effectHtml = rendered.html
  if (i >= 5) effectTimes.push(performance.now() - start)
}

process.stdout.write(
  [
    `| framework | render to HTML (ms, median of ${runs}) | HTML bytes | hydration |`,
    "|---|---:|---:|---|",
    `| sigil | ${median(sigilTimes).toFixed(2)} | ${sigilHtml.length} | \`hydrate\` |`,
    `| effect/ui | ${median(effectTimes).toFixed(2)} | ${effectHtml.length} | \`HtmlHydrate.hydrate\` |`,
  ].join("\n") + "\n",
)
