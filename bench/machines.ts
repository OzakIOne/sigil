/**
 * Machine density: memory per live machine and event throughput, for sigil,
 * Dunky (@dunky.dev/state-machine), XState and Zag on the same scenarios
 * (bench/machines/src/engine.ts: a 2-field and a 64-field context, a
 * boolean, a dialog statechart whose Open state owns work), in headless
 * Chrome.
 *
 * - Memory: 5,000 machines built and held, each sent its event, in a fresh
 *   page; the heap after forced GCs minus the heap before, divided by 5,000
 *   (median of three pages).
 * - Throughput: events per second sent to one machine whose changed field a
 *   listener reads (sigil: `handle.send.Hit()` and a `watch` on
 *   `handle.select`; Dunky: `select(...).subscribe`; XState: `subscribe`
 *   with a diff). Zag's `send` is batched to a microtask: memory only.
 *
 * Exits 1 when, in a scenario, sigil's memory per machine or its throughput
 * is further from Dunky's than the gate allows (the ratio measured when the
 * gate was set, +20%). Ratios to a library measured in the same run hold
 * across machines where absolute numbers do not.
 * Usage: node bench/machines.ts [--chrome=path] [--count=5000]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
import type { Browser } from "playwright-core"
import { here, serve } from "./browser/serve.ts"
import { type Scenario, scenarios } from "./machines/src/engine.ts"

const impls = ["sigil", "dunky", "xstate", "zag"] as const
type Impl = (typeof impls)[number]

const count = Number(
  process.argv.find((arg) => arg.startsWith("--count="))?.slice(8) ?? 5000,
)

/**
 * sigil against Dunky, per scenario: memory per machine (sigil ÷ Dunky) and
 * throughput (Dunky ÷ sigil) may not exceed these. Memory is the ratio
 * measured 2026-12-14, once the core stopped running the replay's and the
 * log's code per actor when they are not provided (1.6×, 1.4×, 1.6×, 2.3×),
 * with ~20% room; throughput the highest measured 2026-12-13
 * (docs/performance.md#machine-density), with ~20% room: 3.4×, 3.5×, 3.0×,
 * 2.8×.
 */
const allowed: Record<Scenario, { memory: number; throughput: number }> = {
  thin: { memory: 1.9, throughput: 4.5 },
  fat: { memory: 1.7, throughput: 4.5 },
  toggle: { memory: 1.9, throughput: 4.0 },
  dialog: { memory: 2.8, throughput: 4.0 },
}

interface Bench {
  readonly supported: boolean
  readonly sync: boolean
  readonly warm: () => void
  readonly build: (count: number, written: boolean) => number
  readonly throughput: (ms: number) => number
}

const open = async (
  browser: Browser,
  url: string,
  impl: Impl,
  scenario: Scenario,
) => {
  const page = await browser.newPage()
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  const session = await page.context().newCDPSession(page)
  await page.goto(`${url}/?impl=${impl}&scenario=${scenario}`)
  await page.waitForFunction(() => "bench" in window)
  const info = await page.evaluate(() => {
    const bench = (window as never as { bench: Bench }).bench
    return { supported: bench.supported, sync: bench.sync }
  })
  return { page, session, errors, ...info }
}

const median = (values: ReadonlyArray<number>) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

/** Bytes per machine: heap after `count` written machines minus the heap before, after forced GCs. */
const memoryOf = async (
  browser: Browser,
  url: string,
  impl: Impl,
  scenario: Scenario,
): Promise<number | undefined> => {
  const runs: Array<number> = []
  for (let run = 0; run < 3; run++) {
    const { page, session, errors, supported } = await open(
      browser,
      url,
      impl,
      scenario,
    )
    if (!supported) {
      await page.close()
      return undefined
    }
    const used = async () => {
      for (let i = 0; i < 3; i++)
        await session.send("HeapProfiler.collectGarbage")
      return (await session.send("Runtime.getHeapUsage")).usedSize
    }
    await page.evaluate(() =>
      (window as never as { bench: Bench }).bench.warm(),
    )
    const before = await used()
    const built = await page.evaluate(
      (n) => (window as never as { bench: Bench }).bench.build(n, true),
      count,
    )
    // Lets work a send started (a dialog's Open state) settle before measuring.
    await page.waitForTimeout(50)
    const after = await used()
    if (built !== count || errors.length > 0)
      throw new Error(
        `${impl} ${scenario}: ${errors.join("; ") || `built ${built}`}`,
      )
    runs.push((after - before) / count)
    await page.close()
  }
  return median(runs)
}

/** Events per second through one machine with a listener, median of three pages. */
const throughputOf = async (
  browser: Browser,
  url: string,
  impl: Impl,
  scenario: Scenario,
): Promise<number | undefined> => {
  const runs: Array<number> = []
  for (let run = 0; run < 3; run++) {
    const { page, errors, supported, sync } = await open(
      browser,
      url,
      impl,
      scenario,
    )
    if (!supported || !sync) {
      await page.close()
      return undefined
    }
    runs.push(
      await page.evaluate(() =>
        (window as never as { bench: Bench }).bench.throughput(400),
      ),
    )
    if (errors.length > 0)
      throw new Error(`${impl} ${scenario}: ${errors.join("; ")}`)
    await page.close()
  }
  return median(runs)
}

const served = await serve(
  here("../machines/vite.config.ts"),
  here("../../node_modules/.cache/bench-machines"),
)
const memory: Record<string, Record<string, number | undefined>> = {}
const throughput: Record<string, Record<string, number | undefined>> = {}
try {
  for (const scenario of scenarios) {
    memory[scenario] = {}
    throughput[scenario] = {}
    for (const impl of impls) {
      memory[scenario][impl] = await memoryOf(
        served.browser,
        served.url,
        impl,
        scenario,
      )
      throughput[scenario][impl] = await throughputOf(
        served.browser,
        served.url,
        impl,
        scenario,
      )
    }
  }
} finally {
  await served.close()
}

const kb = (bytes: number | undefined) =>
  bytes === undefined ? "n/a" : `${(bytes / 1024).toFixed(2)} KB`
const rate = (perSecond: number | undefined) =>
  perSecond === undefined
    ? "n/a"
    : perSecond >= 1e6
      ? `${(perSecond / 1e6).toFixed(2)} M/s`
      : `${(perSecond / 1e3).toFixed(1)} K/s`
const cell = (text: string) => text.padStart(12)

const lines = [
  `Memory per machine (${count.toLocaleString("en")} live machines, each sent its event) and events/s through one observed machine, headless Chrome:`,
  "",
  `${"scenario".padEnd(9)}${impls.map((impl) => cell(`${impl} mem`)).join("")}${impls.map((impl) => cell(`${impl} ev/s`)).join("")}`,
  ...scenarios.map(
    (scenario) =>
      scenario.padEnd(9) +
      impls.map((impl) => cell(kb(memory[scenario]![impl]))).join("") +
      impls.map((impl) => cell(rate(throughput[scenario]![impl]))).join(""),
  ),
  "",
]
const failures: Array<string> = []
for (const scenario of scenarios) {
  const memoryRatio = memory[scenario]!["sigil"]! / memory[scenario]!["dunky"]!
  const throughputRatio =
    throughput[scenario]!["dunky"]! / throughput[scenario]!["sigil"]!
  const gate = allowed[scenario]
  lines.push(
    `${scenario}: sigil uses ${memoryRatio.toFixed(1)}× Dunky's memory (allowed ${gate.memory}×) and sends ${throughputRatio.toFixed(1)}× fewer events/s (allowed ${gate.throughput}×).`,
  )
  if (memoryRatio > gate.memory)
    failures.push(
      `${scenario}: memory ${memoryRatio.toFixed(2)}× > ${gate.memory}×`,
    )
  if (throughputRatio > gate.throughput)
    failures.push(
      `${scenario}: throughput ${throughputRatio.toFixed(2)}× > ${gate.throughput}×`,
    )
}
process.stdout.write(`${lines.join("\n")}\n`)
if (failures.length > 0) {
  process.stderr.write(`sigil regressed: ${failures.join(", ")}\n`)
  process.exit(1)
}
