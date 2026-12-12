/**
 * Leak gate: in headless Chrome, mounts and unmounts each sigil view 50 times
 * (1,000 rows in a `For`; a modal `Dialog` from @sigil/kit, unmounted while
 * open; a routed app after a navigation), then compares DOM nodes, event
 * listeners (`Memory.getDOMCounters`) and the JS heap after forced GCs with
 * the numbers after 5 warm-up rounds. Exits 1 when any of them grew past its
 * tolerance. The page is bench/browser/leaks.tsx.
 * Usage: node bench/leaks.ts [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
import type { CDPSession, Page } from "playwright-core"
import { here, serve } from "./browser/serve.ts"
import type { Part } from "./browser/leaks.tsx"

const cycles = 50
const warmups = 5
// Nodes and listeners must not grow at all. The heap may: V8 keeps compiling
// optimized code for a while (a snapshot diff of the dialog's 0.5 MB showed
// only InstructionStream/Code objects), so it gets 1 MB.
const tolerance = { nodes: 0, listeners: 0, heap: 1_000_000 }

interface Counts {
  readonly nodes: number
  readonly listeners: number
  readonly heap: number
}

type Leaks = {
  readonly mount: (part: Part) => Promise<void>
  readonly unmount: () => Promise<void>
}
const leaks = (page: Page) =>
  page.evaluateHandle(() => (window as never as { leaks: Leaks }).leaks)

/** What each part does between mount and unmount. */
// Waits go through locators: `page.waitForSelector` returns an element handle
// that keeps the old tree alive and would read as a leak.
const use: Record<Part, (page: Page) => Promise<void>> = {
  list: async (page) => {
    await page.waitForFunction(
      () => document.querySelectorAll("tr").length === 1000,
    )
    await page.click("tr:nth-child(3) a")
  },
  // Left open: its document listeners and focus trap belong to the Open
  // state, which unmounting must stop.
  dialog: async (page) => {
    await page.focus("[aria-haspopup=dialog]")
    await page.keyboard.press("Enter")
    await page.waitForFunction(() =>
      document.querySelector("[role=dialog]")?.contains(document.activeElement),
    )
  },
  route: async (page) => {
    await page.locator("#home").waitFor()
    await page.click("text=Item 42")
    await page.locator("#item").waitFor()
  },
}

const cycle = async (page: Page, part: Part) => {
  await (await leaks(page)).evaluate((l, part) => l.mount(part), part)
  await use[part](page)
  await (await leaks(page)).evaluate((l) => l.unmount())
}

const count = async (session: CDPSession): Promise<Counts> => {
  for (let i = 0; i < 3; i++) await session.send("HeapProfiler.collectGarbage")
  const dom = await session.send("Memory.getDOMCounters")
  const heap = await session.send("Runtime.getHeapUsage")
  return {
    nodes: dom.nodes,
    listeners: dom.jsEventListeners,
    heap: heap.usedSize,
  }
}

const served = await serve(
  here("vite.config.ts"),
  here("../../node_modules/.cache/bench-browser"),
)
const growth = async (part: Part): Promise<Counts> => {
  const page = await served.browser.newPage()
  const errors: Array<Error> = []
  page.on("pageerror", (error) => errors.push(error))
  const session = await page.context().newCDPSession(page)
  await page.goto(`${served.url}/`)
  await page.waitForFunction(() => "leaks" in window)
  for (let i = 0; i < warmups; i++) await cycle(page, part)
  const before = await count(session)
  for (let i = 0; i < cycles; i++) await cycle(page, part)
  const after = await count(session)
  await page.close()
  if (errors.length > 0) throw errors[0]
  return {
    nodes: after.nodes - before.nodes,
    listeners: after.listeners - before.listeners,
    heap: after.heap - before.heap,
  }
}

const failures: Array<string> = []
try {
  for (const part of ["list", "dialog", "route"] as const) {
    const grown = await growth(part)
    process.stdout.write(
      `${part}: after ${cycles} mount/unmount rounds, ${grown.nodes} more DOM nodes, ` +
        `${grown.listeners} more listeners, ${(grown.heap / 1e6).toFixed(2)} MB more heap.\n`,
    )
    const left = [
      ...(grown.nodes > tolerance.nodes ? [`${grown.nodes} DOM nodes`] : []),
      ...(grown.listeners > tolerance.listeners
        ? [`${grown.listeners} event listeners`]
        : []),
      ...(grown.heap > tolerance.heap ? [`${grown.heap} bytes of heap`] : []),
    ]
    if (left.length > 0) failures.push(`${part} left ${left.join(", ")}`)
  }
} finally {
  await served.close()
}
if (failures.length > 0) {
  process.stderr.write(`Leak: ${failures.join("; ")}.\n`)
  process.exit(1)
}
