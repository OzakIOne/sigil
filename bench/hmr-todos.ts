/**
 * Hot updates in Chrome: runs the todos example's `vite dev` server, types in
 * its field, edits the page module's heading on disk, and checks the page
 * shows the new heading without a reload while the field keeps its text and
 * focus. Restores the file. Usage: node bench/hmr-todos.ts
 */
// @effect-diagnostics-next-line nodeBuiltinImport:off -- a script that edits a file
import fs from "node:fs"
// @effect-diagnostics-next-line nodeBuiltinImport:off -- a script that edits a file
import path from "node:path"
import { chromium } from "playwright-core"
import { createServer } from "vite"

const root = path.resolve(import.meta.dirname, "../examples/todos")
const file = path.join(root, "src/TodoPage.ts")
const source = fs.readFileSync(file, "utf8")
const before = 'h.h1({ class: styles.title }, "todos")'
if (!source.includes(before)) throw new Error(`${file} has no ${before}`)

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
  const page = await browser.newPage()
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  let loads = 0
  page.on("load", () => loads++)
  await page.goto(url)
  const field = page.getByPlaceholder("What needs to be done?")
  await field.waitFor()
  // Hydration and Vite's client: the HMR socket connects after the page's script ran.
  await page.waitForLoadState("networkidle")
  await page.evaluate(() => {
    ;(window as { marker?: number }).marker = 1
  })
  await field.click()
  await field.pressSequentially("half typed")
  const heading = page.getByRole("heading", { level: 1 })
  check(
    (await heading.textContent()) === "todos",
    "the heading is first 'todos'",
  )

  fs.writeFileSync(
    file,
    source.replace(before, before.replace('"todos"', '"todos, edited"')),
  )
  await page.waitForFunction(
    () => document.querySelector("h1")?.textContent === "todos, edited",
    undefined,
    { timeout: 10_000 },
  )
  check(true, "the edited heading shows")
  check(loads === 1, `no reload (${loads} loads)`)
  check(
    (await page.evaluate(() => (window as { marker?: number }).marker)) === 1,
    "the window is the same",
  )
  check((await field.inputValue()) === "half typed", "the field keeps its text")
  check(
    await field.evaluate((el) => el === document.activeElement),
    "the field keeps its focus",
  )
  check(errors.length === 0, `no page errors ${errors.join("; ")}`)
} finally {
  fs.writeFileSync(file, source)
  await browser.close()
  await server.close()
}
if (failures.length > 0) process.exit(1)
