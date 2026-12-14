/**
 * TodoMVC's forms in headless Chrome with JavaScript off: builds
 * examples/todomvc, serves it with `vite preview`, and adds, completes and
 * deletes a todo by posting its forms (a row is one form: its toggle and
 * delete buttons post to their own server function). Then the same with
 * JavaScript on. Exits 1 on a failed check.
 * Usage: node bench/forms-check.ts [--chrome=path]
 */
// Drives Vite and Playwright, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalConsole:skip-file
import { chromium, type Page } from "playwright-core"
import { createBuilder, preview } from "vite"

const chrome =
  process.argv.find((a) => a.startsWith("--chrome="))?.split("=")[1] ??
  "/etc/profiles/per-user/neolectron/bin/google-chrome"
const root = new URL("../examples/todomvc/", import.meta.url).pathname
const outDir = `${root}node_modules/.bench/forms-check`

const failures: Array<string> = []
const expect = (actual: unknown, wanted: unknown, what: string) => {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted)
  process.stdout.write(
    `${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(actual)}`}\n`,
  )
  if (!ok) failures.push(what)
}

const builder = await createBuilder({
  root,
  configFile: `${root}vite.config.ts`,
  logLevel: "silent",
  build: { outDir, emptyOutDir: true },
})
await builder.buildApp()
const server = await preview({
  root,
  configFile: `${root}vite.config.ts`,
  logLevel: "silent",
  build: { outDir },
  preview: { port: 4181, strictPort: true },
})
const browser = await chromium.launch({ executablePath: chrome })

const titles = (page: Page) =>
  page.$$eval(".todo-list li", (rows) =>
    rows.map(
      (row) =>
        `${row.querySelector("label")!.textContent}${row.classList.contains("completed") ? " ✔" : ""}`,
    ),
  )

for (const javaScriptEnabled of [false, true]) {
  const what = javaScriptEnabled ? "JS on" : "JS off"
  const context = await browser.newContext({ javaScriptEnabled })
  const page = await context.newPage()
  await page.goto("http://localhost:4181/")
  const title = `walk ${what}`
  await page.fill(".new-todo", title)
  await page.press(".new-todo", "Enter")
  await page.waitForSelector(`.todo-list label:text-is("${title}")`)
  expect((await titles(page)).includes(title), true, `${what}: Enter adds it`)
  await page.click(`[aria-label="Mark ${title} as complete"]`)
  await page.waitForSelector(`[aria-label="Mark ${title} as active"]`)
  expect(
    (await titles(page)).includes(`${title} ✔`),
    true,
    `${what}: the toggle button completes it`,
  )
  await page.click(`[aria-label="Delete ${title}"]`)
  await page.waitForSelector(`.todo-list label:text-is("${title}")`, {
    state: "detached",
  })
  expect(
    (await titles(page)).some((t) => t.startsWith(title)),
    false,
    `${what}: the delete button of the same form removes it`,
  )
  await context.close()
}
await browser.close()
await server.close()
if (failures.length > 0) process.exit(1)
