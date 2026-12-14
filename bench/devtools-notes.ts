/**
 * The in-page devtools in Chrome on the notes example's `vite dev` server:
 * opens the panel (in its shadow root), checks each tab against what the app
 * did (actors and their state, the event log by trace and kind, the router's
 * matches and loader timings, diagnostics, the timeline's back and resume,
 * the export), and saves a screenshot of each tab.
 * Usage: node bench/devtools-notes.ts [screenshot dir]
 */
// Drives Playwright and Vite, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics-next-line nodeBuiltinImport:off -- a script that runs a dev server
import path from "node:path"
import { chromium } from "playwright-core"
import { createServer } from "vite"

const root = path.resolve(import.meta.dirname, "../examples/notes")
const shots = process.argv[2]
const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  logLevel: "error",
  server: { port: 0, strictPort: false },
})
await server.listen()
const url = server.resolvedUrls!.local[0]!
const browser = await chromium.launch({
  executablePath: "/etc/profiles/per-user/neolectron/bin/google-chrome",
  headless: true,
})
const failures: Array<string> = []
const check = (ok: boolean, what: string) => {
  process.stdout.write(`${ok ? "ok  " : "FAIL"} ${what}\n`)
  if (!ok) failures.push(what)
}
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(url)
  await page.getByRole("heading", { name: "Home" }).waitFor()
  await page.waitForLoadState("networkidle")

  // Playwright's locators go into open shadow roots.
  const panel = page.locator("sigil-devtools")
  check(
    await panel.evaluate((host) => host.shadowRoot !== null),
    "the panel is in a shadow root",
  )
  await panel.getByRole("button", { name: "sigil devtools" }).click()
  const shot = async (name: string) => {
    if (shots !== undefined)
      await page.screenshot({ path: path.join(shots, `devtools-${name}.png`) })
  }

  // Actors.
  const session = panel.getByRole("listitem", { name: "session#1" })
  await session.waitFor({ timeout: 5000 })
  check(
    (await session.textContent())?.includes('"_tag"') === true,
    "the session actor shows its state",
  )
  // The notes list loads in the browser (the home page came from the server).
  await page.getByRole("link", { name: "Notes", exact: true }).click()
  await page.locator("aside li").first().waitFor({ timeout: 5000 })
  await page.getByRole("link", { name: "Settings", exact: true }).click()
  await page.getByRole("heading", { name: "Settings" }).waitFor()
  await panel
    .getByRole("listitem", { name: "account#1" })
    .waitFor({ timeout: 5000 })
  check(true, "an actor started by the page shows up live")
  await shot("actors")

  // Event log.
  await panel.getByRole("tab", { name: "Event log" }).click()
  const traces = panel.getByRole("region", { name: /^trace / })
  check(
    (await traces.count()) >= 2,
    `navigations are grouped by trace (${await traces.count()})`,
  )
  const settingsTrace = traces.filter({
    hasText: 'navigate commit {"href":"/settings"',
  })
  check(
    (await settingsTrace.count()) === 1,
    "the settings navigation is one trace",
  )
  check(
    (await settingsTrace.getByText(/navigate start/).count()) === 1,
    "its start is in the same trace as its commit",
  )
  const actorKind = panel.getByRole("button", { name: "actor", exact: true })
  await actorKind.click()
  check(
    (await actorKind.getAttribute("aria-pressed")) === "false",
    "a kind is turned off",
  )
  check(
    (await panel.getByText(/#\d+ actor /).count()) === 0,
    "its entries are hidden",
  )
  await actorKind.click()
  check((await panel.getByText(/#\d+ actor /).count()) > 0, "and shown again")
  await shot("log")

  // Router.
  await panel.getByRole("tab", { name: "Router" }).click()
  check(
    (await panel.getByLabel("Location").textContent()) === "/settings",
    "the router tab shows the location",
  )
  const rows = panel.getByRole("table", { name: "Matches" }).getByRole("row")
  check(
    (await rows.count()) >= 3,
    `it lists the matches (${(await rows.count()) - 1})`,
  )
  check(
    (await panel
      .getByRole("list", { name: "Loaders" })
      .getByText(/\d+ ms · success/)
      .count()) > 0,
    "it lists loader timings",
  )
  await shot("router")

  // Diagnostics.
  await panel.getByRole("tab", { name: "Diagnostics" }).click()
  check(
    await panel.getByRole("list", { name: "Diagnostics" }).isVisible(),
    "the diagnostics tab shows",
  )
  await shot("diagnostics")

  // Timeline.
  await panel.getByRole("tab", { name: "Timeline" }).click()
  const status = panel.getByRole("status", { name: "Replay" })
  const live = (await status.textContent()) ?? ""
  check(/^live · \d+ steps$/.test(live), `the timeline is live (${live})`)
  await panel.getByRole("button", { name: "◀ Back" }).click()
  await page.waitForFunction(
    () =>
      document
        .querySelector("sigil-devtools")
        ?.shadowRoot?.querySelector("[aria-label=Replay]")
        ?.textContent?.startsWith("step") === true,
  )
  // Back from the settings commit shows the notes page again.
  await page.waitForURL(/\/notes$/, { timeout: 5000 })
  await page
    .getByRole("heading", { name: "Settings" })
    .waitFor({ state: "detached", timeout: 5000 })
  check(true, "back travels: the app shows the page before")
  await shot("timeline")
  await panel.getByRole("button", { name: "Resume" }).click()
  await page
    .getByRole("heading", { name: "Settings" })
    .waitFor({ timeout: 5000 })
  check(
    (await status.textContent())?.startsWith("live") === true,
    "resume goes back to live",
  )
  const href = await panel
    .getByRole("link", { name: "Export recording" })
    .getAttribute("href")
  const recording = JSON.parse(
    decodeURIComponent(href!.slice("data:application/json,".length)),
  )
  check(
    Array.isArray(recording.entries) && recording.entries.length > 0,
    "the export is a recording",
  )
  check(errors.length === 0, `no page errors ${errors.join("; ")}`)
} finally {
  await browser.close()
  await server.close()
}
if (failures.length > 0) process.exit(1)
