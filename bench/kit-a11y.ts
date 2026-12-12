/**
 * Accessibility and focus of @sigil/kit in headless Chrome: drives the modal
 * `Dialog` and the `Tabs` of bench/browser/kit.tsx by keyboard, checks where
 * focus goes, and runs axe-core on every state. Exits 1 on a failed check or
 * any axe violation.
 * Usage: node bench/kit-a11y.ts [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics newPromise:skip-file
// @effect-diagnostics globalTimers:skip-file
import { createRequire } from "node:module"
import type { Page } from "playwright-core"
import { here, serve } from "./browser/serve.ts"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")

interface Violation {
  readonly id: string
  readonly help: string
  readonly nodes: ReadonlyArray<{ readonly html: string }>
}

const failures: Array<string> = []
const expect = (ok: boolean, what: string) => {
  process.stdout.write(`${ok ? "ok  " : "FAIL"} ${what}\n`)
  if (!ok) failures.push(what)
}

const audit = async (page: Page, state: string) => {
  const violations = await page.evaluate(async () => {
    const axe = (
      window as never as {
        axe: {
          run: (context: Document) => Promise<{ violations: Array<Violation> }>
        }
      }
    ).axe
    return (await axe.run(document)).violations.map((v) => ({
      id: v.id,
      help: v.help,
      nodes: v.nodes.map((n) => ({ html: n.html })),
    }))
  })
  expect(violations.length === 0, `axe: no violation (${state})`)
  for (const v of violations)
    process.stdout.write(
      `     ${v.id}: ${v.help}\n${v.nodes.map((n) => `       ${n.html}`).join("\n")}\n`,
    )
}

/** What `document.activeElement` is: a selector-ish label for messages and checks. */
const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    if (el === null || el === document.body) return "body"
    return el.id !== "" ? `#${el.id}` : (el.textContent?.trim() ?? el.tagName)
  })
const focusInDialog = (page: Page) =>
  page.evaluate(
    () =>
      document
        .querySelector("[role=dialog]")
        ?.contains(document.activeElement) ?? false,
  )
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      ),
  )

const run = async (page: Page) => {
  await page.goto(`${served.url}/kit.html`)
  await page.locator("[role=tablist]").waitFor()
  await page.addScriptTag({ path: axePath })
  await audit(page, "closed dialog, first tab")

  // Dialog: Enter on the trigger opens it and moves focus in.
  const trigger = page.locator("[aria-haspopup=dialog]")
  await trigger.focus()
  await page.keyboard.press("Enter")
  await page.waitForFunction(
    () =>
      document.querySelector("[role=dialog]")?.hasAttribute("hidden") === false,
  )
  await settle(page)
  expect(
    (await trigger.getAttribute("aria-expanded")) === "true",
    "dialog: trigger says aria-expanded=true",
  )
  expect(
    await focusInDialog(page),
    `dialog: focus moved in (${await active(page)})`,
  )
  expect(
    (await active(page)) === "#name",
    "dialog: focus is on its first field",
  )
  await audit(page, "open dialog")

  // Modal: Tab and Shift+Tab stay inside.
  const visited: Array<string> = []
  let trapped = true
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab")
    trapped &&= await focusInDialog(page)
    visited.push(await active(page))
  }
  expect(trapped, `dialog: Tab is trapped (${visited.join(" → ")})`)
  await page.locator("#name").focus()
  await page.keyboard.press("Shift+Tab")
  expect(
    (await active(page)) === "Close" || (await active(page)) === "x",
    `dialog: Shift+Tab from the first field wraps to the last (${await active(page)})`,
  )

  // Escape closes and gives focus back to the trigger.
  await page.keyboard.press("Escape")
  await page.waitForFunction(
    () =>
      document.querySelector("[role=dialog]")?.hasAttribute("hidden") === true,
  )
  await settle(page)
  expect(
    await trigger.evaluate((el) => el === document.activeElement),
    `dialog: Escape returns focus to the trigger (${await active(page)})`,
  )
  await audit(page, "dialog closed again")

  // Tabs: arrow keys, Home and End move selection and focus together.
  const tabs = page.locator("[role=tab]")
  const selected = () =>
    page.evaluate(() => ({
      tab: document.querySelector("[role=tab][aria-selected=true]")
        ?.textContent,
      focused: document.activeElement?.textContent,
      panel: Array.from(document.querySelectorAll("[role=tabpanel]"))
        .filter((p) => !(p as HTMLElement).hidden)
        .map((p) => p.textContent),
    }))
  await tabs.first().focus()
  const steps: ReadonlyArray<readonly [string, string, string]> = [
    ["ArrowRight", "Billing", "Billing settings."],
    ["ArrowRight", "Danger zone", "Danger zone."],
    ["ArrowRight", "Account", "Account settings."],
    ["ArrowLeft", "Danger zone", "Danger zone."],
    ["Home", "Account", "Account settings."],
    ["End", "Danger zone", "Danger zone."],
  ]
  for (const [key, tab, panel] of steps) {
    await page.keyboard.press(key)
    await settle(page)
    const now = await selected()
    expect(
      now.tab === tab &&
        now.focused === tab &&
        now.panel.length === 1 &&
        now.panel[0] === panel,
      `tabs: ${key} selects and focuses "${tab}" and shows its panel (${JSON.stringify(now)})`,
    )
    await audit(page, `tab "${tab}" selected`)
  }
  const tabStops = await tabs.evaluateAll(
    (els) => els.filter((el) => el.getAttribute("tabindex") !== "-1").length,
  )
  expect(tabStops === 1, "tabs: one tab stop (roving tabindex)")
}

const served = await serve(
  here("vite.config.ts"),
  here("../../node_modules/.cache/bench-browser"),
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
  process.stderr.write(
    `${failures.length} kit accessibility check(s) failed.\n`,
  )
  process.exit(1)
}
