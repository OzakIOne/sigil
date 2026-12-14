/**
 * A server-rendered page in headless Chrome, as the browser receives it: for
 * each run, the time to the first byte (Navigation Timing `responseStart`),
 * to the page's content in the app's container (`--shown`, a selector), to the
 * slow part (`--slow`, a selector), to the hydration (`start` claimed the
 * container), and to the end of the
 * response. Fails when the page logs a hydration mismatch or an error, or
 * when the slow part is missing at the end. Medians over `--runs`.
 * Usage: node bench/stream.ts http://localhost:3000/dashboard/invoices/2
 *   [--shown=selector] [--slow=selector] [--runs=5] [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalTimers:skip-file
import { chromium } from "playwright-core"

const flag = (name: string) =>
  process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.slice(name.length + 3)
const url = process.argv.slice(2).find((arg) => !arg.startsWith("--"))!
const shown = flag("shown") ?? "#app h3"
const slow = flag("slow") ?? "#app h4 ~ ul li"
const runs = Number(flag("runs") ?? 5)

const browser = await chromium.launch({
  executablePath:
    flag("chrome") ?? "/etc/profiles/per-user/neolectron/bin/google-chrome",
  headless: true,
})

interface Run {
  readonly ttfb: number
  readonly shown: number
  readonly slow: number
  readonly hydrated: number
  readonly end: number
}

const failures: Array<string> = []
const results: Array<Run> = []
for (let i = 0; i < runs; i++) {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on("console", (message) => {
    // A failed request is reported by its response, below.
    if (message.text().startsWith("Failed to load resource")) return
    if (
      message.type() === "error" ||
      message.text().includes("SIGIL_HYDRATION_MISMATCH")
    )
      failures.push(`run ${i}: ${message.text()}`)
  })
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().endsWith("/favicon.ico"))
      failures.push(`run ${i}: ${response.status()} ${response.url()}`)
  })
  page.on("pageerror", (error) => failures.push(`run ${i}: ${error.message}`))
  // Each time is taken in the page, from the start of the navigation.
  await page.addInitScript(
    ({ shown, slow }) => {
      const seen: Record<string, number> = {}
      ;(globalThis as { __seen?: unknown }).__seen = seen
      const look = () => {
        const now = performance.now()
        if (seen.shown === undefined && document.querySelector(shown) !== null)
          seen.shown = now
        if (seen.slow === undefined && document.querySelector(slow) !== null)
          seen.slow = now
        // `hydrate` marks the container it claimed with a `<!--sigil-->` comment.
        const first = document.querySelector("#app")?.firstChild
        if (
          seen.hydrated === undefined &&
          first?.nodeType === Node.COMMENT_NODE &&
          first.textContent === "sigil"
        )
          seen.hydrated = now
      }
      new MutationObserver(look).observe(document, {
        subtree: true,
        childList: true,
      })
      const tick = () => {
        look()
        if (seen.hydrated === undefined || seen.slow === undefined)
          setTimeout(tick, 2)
      }
      tick()
    },
    { shown, slow },
  )
  await page.goto(url, { waitUntil: "load" })
  await page.waitForFunction(
    () => {
      const seen = (globalThis as { __seen?: Record<string, number> }).__seen
      return seen?.hydrated !== undefined && seen.slow !== undefined
    },
    undefined,
    { timeout: 15_000 },
  )
  const run = await page.evaluate(() => {
    const seen = (globalThis as { __seen?: Record<string, number> }).__seen!
    const nav = performance.getEntriesByType(
      "navigation",
    )[0] as PerformanceNavigationTiming
    return {
      ttfb: nav.responseStart,
      shown: seen.shown!,
      slow: seen.slow!,
      hydrated: seen.hydrated!,
      end: nav.responseEnd,
    }
  })
  results.push(run)
  await context.close()
}
await browser.close()

const median = (key: keyof Run) => {
  const sorted = results.map((run) => run[key]).sort((a, b) => a - b)
  return Math.round(sorted[Math.floor(sorted.length / 2)]!)
}
process.stdout.write(
  `${url} (${runs} runs, medians in ms): first byte ${median("ttfb")}, content ${median("shown")}, slow part ${median("slow")}, hydrated ${median("hydrated")}, response end ${median("end")}\n`,
)
if (failures.length > 0) {
  process.stderr.write(`${failures.join("\n")}\n`)
  process.exit(1)
}
