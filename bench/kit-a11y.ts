/**
 * Accessibility and focus of @sigil/kit in headless Chrome: drives the
 * dialogs and tabs of bench/browser/kit.tsx by keyboard, checks every row of
 * docs/kit/dialog.md and docs/kit/tabs.md, and runs axe-core on every state.
 * Exits 1 on a failed check or any axe violation.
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

/** The focused element's id, or its text when it has none. */
const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    if (el === null || el === document.body) return "body"
    return el.id !== "" ? el.id : (el.textContent?.trim() ?? el.tagName)
  })
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      ),
  )
const byId = (page: Page, id: string) => page.locator(`[id="${id}"]`)
const attr = (page: Page, id: string, name: string) =>
  byId(page, id).getAttribute(name)
const shown = (page: Page, id: string) =>
  page.evaluate(
    (id) => document.getElementById(id)?.closest("[hidden]") === null,
    id,
  )
const press = async (page: Page, key: string) => {
  await page.keyboard.press(key)
  await settle(page)
}

/**
 * Each check names its row in docs/kit/dialog.md (D-…) or docs/kit/tabs.md
 * (T-…), the WAI-ARIA Authoring Practices tables.
 */
const run = async (page: Page) => {
  await page.goto(`${served.url}/kit.html`)
  await page.locator("[role=tablist]").first().waitFor()
  await page.addScriptTag({ path: axePath })
  await audit(page, "closed dialogs, first tabs")

  // Dialog
  expect(
    (await attr(page, "modal:trigger", "aria-haspopup")) === "dialog" &&
      (await attr(page, "modal:trigger", "aria-expanded")) === "false" &&
      (await attr(page, "modal:trigger", "aria-controls")) === "modal:content",
    "D-A5 the trigger says what it opens and that it is closed",
  )
  await byId(page, "modal:trigger").focus()
  await press(page, "Enter")
  expect(await shown(page, "modal:content"), "dialog: Enter opens it")
  expect(
    (await attr(page, "modal:trigger", "aria-expanded")) === "true",
    "D-A5 the trigger says it is open",
  )
  expect(
    (await active(page)) === "name",
    `D-K1 focus moved to the first focusable element inside (${await active(page)})`,
  )
  expect(
    (await attr(page, "modal:content", "role")) === "dialog",
    "D-A1 role dialog",
  )
  expect(
    (await attr(page, "modal:content", "aria-modal")) === "true",
    "D-A2 aria-modal=true",
  )
  expect(
    (await page.evaluate(
      () =>
        document.getElementById(
          document
            .getElementById("modal:content")!
            .getAttribute("aria-labelledby")!,
        )?.textContent,
    )) === "Delete account?",
    "D-A3 aria-labelledby names it by its title",
  )
  expect(
    (await page.evaluate(
      () =>
        document.getElementById(
          document
            .getElementById("modal:content")!
            .getAttribute("aria-describedby")!,
        )?.textContent,
    )) === "This cannot be undone.",
    "D-A4 aria-describedby points at its description",
  )
  expect(
    (await attr(page, "modal:closeTrigger", "aria-label")) === "Close",
    "D-A6 the close button is named Close",
  )
  await audit(page, "open modal dialog")

  const forward: Array<string> = []
  for (let i = 0; i < 3; i++) {
    await press(page, "Tab")
    forward.push(await active(page))
  }
  expect(
    forward.join(" → ") === "confirm → modal:closeTrigger → name",
    `D-K2 Tab cycles inside, last to first (${forward.join(" → ")})`,
  )
  const backward: Array<string> = []
  for (let i = 0; i < 2; i++) {
    await press(page, "Shift+Tab")
    backward.push(await active(page))
  }
  expect(
    backward.join(" → ") === "modal:closeTrigger → confirm",
    `D-K3 Shift+Tab cycles inside, first to last (${backward.join(" → ")})`,
  )
  // A user's scroll: a script can still scroll an `overflow: hidden` page.
  const before = await page.evaluate(() => window.scrollY)
  await page.mouse.move(200, 200)
  await page.mouse.wheel(0, 800)
  await settle(page)
  const scroll = await page.evaluate(
    (before) => ({
      overflow: getComputedStyle(document.documentElement).overflow,
      moved: window.scrollY !== before,
    }),
    before,
  )
  expect(
    scroll.overflow === "hidden" && !scroll.moved,
    `D-K6 the page behind does not scroll (${JSON.stringify(scroll)})`,
  )
  await press(page, "Escape")
  expect(!(await shown(page, "modal:content")), "D-K4 Escape closes it")
  expect(
    (await active(page)) === "modal:trigger",
    `D-K5 focus returns to the trigger (${await active(page)})`,
  )
  await audit(page, "modal dialog closed again")

  await byId(page, "modal:trigger").click()
  await settle(page)
  await page.mouse.click(5, 5)
  await settle(page)
  expect(
    !(await shown(page, "modal:content")),
    "D-K6 a press outside closes it",
  )
  await page.mouse.wheel(0, 800)
  await settle(page)
  expect(
    (await page.evaluate(() => window.scrollY)) > 0,
    "D-K6 scrolling is back once closed",
  )
  await page.evaluate(() => window.scrollTo(0, 0))

  await byId(page, "note:trigger").focus()
  await press(page, "Enter")
  expect(
    (await attr(page, "note:content", "aria-modal")) === null,
    "D-K7 a non-modal dialog has no aria-modal",
  )
  await press(page, "Tab")
  expect(
    (await active(page)) === "after-note",
    `D-K7 Tab leaves a non-modal dialog (${await active(page)})`,
  )
  await audit(page, "open non-modal dialog")
  await press(page, "Escape")

  // Tabs
  expect(
    (await page
      .locator("[role=tablist]")
      .first()
      .getAttribute("aria-label")) === "Settings sections",
    "T-A1 the tab list has role tablist and a name",
  )
  await byId(page, "after-note").focus()
  await press(page, "Tab")
  expect(
    (await active(page)) === "tabs:trigger-account",
    `T-K1 Tab into the list focuses the selected tab (${await active(page)})`,
  )
  const selected = () =>
    page.evaluate(() => ({
      tab: document.querySelector(
        "#tabs\\:list [aria-selected=true], [role=tab][aria-selected=true]",
      )?.textContent,
      focused: document.activeElement?.textContent,
      panel: Array.from(document.querySelectorAll("[id^='tabs:content-']"))
        .filter((p) => !(p as HTMLElement).hidden)
        .map((p) => p.textContent),
    }))
  const steps: ReadonlyArray<readonly [string, string, string, string]> = [
    ["T-K4", "ArrowRight", "Billing", "Billing settings."],
    ["T-K4", "ArrowRight", "Danger zone", "Danger zone."],
    ["T-K4", "ArrowRight", "Account", "Account settings."],
    ["T-K3", "ArrowLeft", "Danger zone", "Danger zone."],
    ["T-K6", "Home", "Account", "Account settings."],
    ["T-K6", "End", "Danger zone", "Danger zone."],
  ]
  for (const [row, key, tab, panel] of steps) {
    await press(page, key)
    const now = await selected()
    expect(
      now.tab === tab &&
        now.focused === tab &&
        now.panel.length === 1 &&
        now.panel[0] === panel,
      `${row} ${key} selects and focuses "${tab}" and shows its panel (${JSON.stringify(now)})`,
    )
    await audit(page, `tab "${tab}" selected`)
  }
  const tabs = page.locator("[id^='tabs:trigger-']")
  expect(
    (
      await tabs.evaluateAll((els) =>
        els.map(
          (el) => `${el.getAttribute("role")}:${el.getAttribute("tabindex")}`,
        ),
      )
    ).join(",") === "tab:-1,tab:-1,tab:0",
    "T-A2 each tab has role tab; only the selected one is a tab stop",
  )
  expect(
    (
      await tabs.evaluateAll((els) =>
        els.map(
          (el) =>
            `${el.getAttribute("aria-selected")}>${el.getAttribute("aria-controls")}`,
        ),
      )
    ).join(",") ===
      "false>tabs:content-account,false>tabs:content-billing,true>tabs:content-danger",
    "T-A4 aria-controls points at each panel; T-A5 aria-selected marks the selected tab",
  )
  expect(
    (
      await page
        .locator("[id^='tabs:content-']")
        .evaluateAll((els) =>
          els.map(
            (el) =>
              `${el.getAttribute("role")}:${el.getAttribute("tabindex")}:${el.getAttribute("aria-labelledby")}`,
          ),
        )
    ).join(",") ===
      "tabpanel:0:tabs:trigger-account,tabpanel:0:tabs:trigger-billing,tabpanel:0:tabs:trigger-danger",
    "T-A3 each panel has role tabpanel and is a tab stop; T-A6 aria-labelledby points at its tab",
  )
  await press(page, "Tab")
  expect(
    (await active(page)) === "tabs:content-danger",
    `T-K2 Tab from the list moves to the selected panel (${await active(page)})`,
  )
  await byId(page, "tabs:trigger-billing").focus()
  await press(page, "Enter")
  const afterEnter = await selected()
  await byId(page, "tabs:trigger-account").focus()
  await press(page, "Space")
  const afterSpace = await selected()
  expect(
    afterEnter.tab === "Billing" && afterSpace.tab === "Account",
    "T-K5 Enter and Space select the focused tab",
  )

  await byId(page, "views:trigger-list").focus()
  await press(page, "ArrowDown")
  const down = await active(page)
  await press(page, "ArrowRight")
  const right = await active(page)
  await press(page, "ArrowUp")
  expect(
    down === "views:trigger-grid" &&
      right === "views:trigger-grid" &&
      (await active(page)) === "views:trigger-list",
    `T-K7 a vertical list moves with Down and Up, not Right (${down}, ${right})`,
  )
  expect(
    (await page
      .locator("[role=tablist]")
      .nth(1)
      .getAttribute("aria-orientation")) === "vertical",
    "T-A7 the tab list says its orientation",
  )
  await audit(page, "vertical tabs")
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
