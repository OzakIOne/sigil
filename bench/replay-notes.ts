/**
 * Time travel in headless Chrome on the notes example: records a session
 * (add a note, open the settings, delete the account through the dialog),
 * steps back through it with the time travel bar, checks that clicks are
 * ignored while travelling and that the add-note task does not run again,
 * then goes back to live. Exits 1 on a failed check.
 * Usage: node bench/replay-notes.ts [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalTimers:skip-file
import type { Page } from "playwright-core"
import { here, serve } from "./browser/serve.ts"

const failures: Array<string> = []
const expect = (ok: boolean, what: string) => {
  process.stdout.write(`${ok ? "ok  " : "FAIL"} ${what}\n`)
  if (!ok) failures.push(what)
}

const text = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .textContent({ timeout: 2000 })
    .catch(() => null)
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true })
const status = (page: Page) => text(page, "footer [role=status]")
const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true })
const back = (page: Page) => button(page, "◀ Back").click()
const notes = (page: Page) => page.locator("aside li").count()

const run = async (page: Page) => {
  await page.goto(`${served.url}/`)
  await page.getByRole("heading", { name: "Home" }).waitFor()

  // Record: add a note (a task), open the settings, delete the account through the dialog.
  await page.getByRole("link", { name: "Notes", exact: true }).click()
  await page.locator("aside li").nth(2).waitFor()
  await button(page, "Add note").click()
  await page.locator("aside li").nth(3).waitFor()
  await page.waitForTimeout(400)
  expect((await notes(page)) === 4, "the add-note task added one note")
  await page.getByRole("link", { name: "Settings" }).click()
  await page.getByRole("heading", { name: "Settings" }).waitFor()
  await tab(page, "Danger zone").click()
  await button(page, "Delete account…").click()
  await page.getByRole("dialog").waitFor()
  await button(page, "Delete").click()
  await button(page, "Deleted").waitFor()
  const live = await status(page)
  expect(live?.startsWith("live · ") ?? false, `the bar is live (${live})`)

  // Back: the Delete click's transitions undone, one step at a time, through the same nodes.
  const trigger = page.locator("[data-part=trigger][data-component=dialog]")
  const node = await trigger.elementHandle()
  for (let i = 0; i < 10 && (await trigger.textContent()) === "Deleted"; i++)
    await back(page)
  expect(
    (await trigger.textContent()) === "Delete account…",
    "back: the account is not deleted",
  )
  expect(
    await trigger.evaluate((el, old) => el === old, node),
    "back: the trigger is the same element (fine-grained update)",
  )
  expect(
    (await status(page))?.startsWith("step ") ?? false,
    `the bar shows the step (${await status(page)})`,
  )
  // While travelling, a click reaches no machine (sent to the tab: the past dialog's backdrop covers it).
  await tab(page, "Profile").dispatchEvent("click")
  await page.waitForTimeout(50)
  expect(
    (await page.getByRole("tab", { selected: true }).textContent()) ===
      "Danger zone",
    "travelling: a tab click is ignored",
  )

  // Live on the same page: the click made while travelling never reached the tabs' actor.
  await button(page, "Live").click()
  expect(
    (await page.getByRole("tab", { selected: true }).textContent()) ===
      "Danger zone",
    "live: the click made while travelling did not reach the tabs",
  )

  // Further back, to the add-note task while it ran: the router goes back to /notes.
  for (
    let i = 0;
    i < 20 && (await text(page, "aside button")) !== "Adding…";
    i++
  )
    await back(page)
  expect(
    new URL(page.url()).pathname === "/notes",
    "back: the router is at /notes",
  )
  expect(
    (await text(page, "aside button")) === "Adding…",
    "back: the add-note task shows running",
  )
  // Its task does not run again: no fifth note, even well after its latency.
  await page.waitForTimeout(700)
  expect(
    (await text(page, "aside button")) === "Adding…",
    "travelling: the running state stays (no task ran)",
  )
  expect((await notes(page)) === 4, "travelling: no note was added again")

  // Live again: the settings page, the account deleted, and clicks work.
  await button(page, "Live").click()
  await page.getByRole("heading", { name: "Settings" }).waitFor()
  expect(
    new URL(page.url()).pathname === "/settings",
    "live: back at /settings",
  )
  expect(
    (await trigger.textContent()) === "Deleted",
    "live: the account is deleted",
  )
  await tab(page, "Profile").click()
  expect(
    (await page.getByRole("tab", { selected: true }).textContent()) ===
      "Profile",
    "live: a tab click works",
  )
  await page.getByRole("link", { name: "Notes", exact: true }).click()
  await page.locator("aside li").nth(3).waitFor()
  await page.waitForTimeout(400)
  expect((await notes(page)) === 4, "live: still four notes")
}

const served = await serve(
  here("../../examples/notes/vite.config.ts"),
  here("../../node_modules/.cache/bench-replay"),
  here("../../examples/notes"),
)
try {
  const page = await served.browser.newPage()
  const errors: Array<Error> = []
  page.on("pageerror", (error) => errors.push(error))
  await run(page)
  for (const error of errors) expect(false, `page error: ${error.message}`)
} finally {
  await served.close()
}
if (failures.length > 0) {
  process.stderr.write(`${failures.length} time travel check(s) failed.\n`)
  process.exit(1)
}
