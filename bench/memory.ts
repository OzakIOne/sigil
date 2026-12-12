/**
 * Memory gate: the JS heap of the bench/dom table (bench/dom/src/sigil.ts: one
 * table machine, rows read through its projection; solid.solid.tsx: one
 * signal per label; both a keyed For) after 10,000 rows, in
 * headless Chrome after forced GCs. Exits 1 when sigil's heap is more than
 * `allowed` times Solid's. Prints the total heap and the part the rows added
 * (heap after the rows minus the heap of the empty table).
 * Usage: node bench/memory.ts [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
import type { Browser } from "playwright-core"
import { here, serve } from "./browser/serve.ts"

const rows = 10_000
// The goal is 1.5× Solid. Measured 2026-12-12: sigil was 2.12× (32.8 MB
// against 15.5 MB), so the gate holds that number +20% until it improves.
const allowed = 2.55
const impls = ["sigil", "solid"] as const

interface Heap {
  readonly empty: number
  readonly full: number
}

const heapOf = async (
  browser: Browser,
  url: string,
  impl: string,
): Promise<Heap> => {
  const page = await browser.newPage()
  const session = await page.context().newCDPSession(page)
  const used = async () => {
    for (let i = 0; i < 3; i++)
      await session.send("HeapProfiler.collectGarbage")
    return (await session.send("Runtime.getHeapUsage")).usedSize
  }
  await page.goto(`${url}/?impl=${impl}`)
  await page.waitForFunction(() => "bench" in window)
  const empty = await used()
  await page.evaluate(() =>
    (
      window as never as { bench: { runLots: () => void | Promise<void> } }
    ).bench.runLots(),
  )
  await page.waitForFunction(
    (count) => document.getElementById("tbody")?.childElementCount === count,
    rows,
  )
  const full = await used()
  await page.close()
  return { empty, full }
}

const served = await serve(
  here("../dom/vite.config.ts"),
  here("../../node_modules/.cache/bench-memory"),
  here("../dom"),
)
const heaps: Record<string, Heap> = {}
try {
  for (const impl of impls)
    heaps[impl] = await heapOf(served.browser, served.url, impl)
} finally {
  await served.close()
}

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const sigil = heaps["sigil"]!
const solid = heaps["solid"]!
const ratio = sigil.full / solid.full
const rowsRatio = (sigil.full - sigil.empty) / (solid.full - solid.empty)
process.stdout.write(
  `Heap after ${rows.toLocaleString("en")} rows: ` +
    impls
      .map(
        (impl) =>
          `${impl} ${mb(heaps[impl]!.full)} (rows ${mb(heaps[impl]!.full - heaps[impl]!.empty)})`,
      )
      .join(", ") +
    `. sigil is ${ratio.toFixed(2)}× Solid (rows alone ${rowsRatio.toFixed(2)}×), allowed ${allowed}×.\n`,
)
if (ratio > allowed) {
  process.stderr.write(`sigil uses more than ${allowed}× Solid's heap.\n`)
  process.exit(1)
}
