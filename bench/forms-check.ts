/**
 * TodoMVC's forms in headless Chrome with JavaScript off: builds
 * examples/todomvc, serves it with `vite preview`, and adds, completes and
 * deletes a todo by posting its forms (a row is one form: its toggle and
 * delete buttons post to their own server function). Then the same with
 * JavaScript on. Both server handlers: the Node server, then the Web Fetch
 * one (`handler: "web"`), in preview and in `vite dev`. Exits 1 on a failed
 * check.
 * Usage: node bench/forms-check.ts [--chrome=path]
 */
// Drives Vite and Playwright, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalConsole:skip-file
import { chromium, type Page } from "playwright-core"
import { sigil } from "@sigil/vite"
import { createBuilder, createServer, preview } from "vite"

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

/** The app's Vite config with one server handler (examples/todomvc/vite.config.ts is the node one). */
const config = (handler: "node" | "web") => ({
  root,
  configFile: false as const,
  logLevel: "silent" as const,
  plugins: [sigil({ server: { entry: "./src/server.ts", handler } })],
  build: { outDir, emptyOutDir: true },
})

const browser = await chromium.launch({ executablePath: chrome })

const titles = (page: Page) =>
  page.$$eval(".todo-list li", (rows) =>
    rows.map(
      (row) =>
        `${row.querySelector("label")!.textContent}${row.classList.contains("completed") ? " ✔" : ""}`,
    ),
  )

const walk = async (base: string, served: string) => {
  for (const javaScriptEnabled of [false, true]) {
    const what = `${served}, ${javaScriptEnabled ? "JS on" : "JS off"}`
    const context = await browser.newContext({ javaScriptEnabled })
    const page = await context.newPage()
    await page.goto(base)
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
}

for (const handler of ["node", "web"] as const) {
  const builder = await createBuilder(config(handler))
  await builder.buildApp()
  const server = await preview({
    ...config(handler),
    preview: { port: 4181, strictPort: true },
  })
  await walk("http://localhost:4181/", `${handler} preview`)
  await server.close()
}
const dev = await createServer({
  ...config("web"),
  server: { port: 4182, strictPort: true },
})
await dev.listen()
await walk("http://localhost:4182/", "web dev")
await dev.close()
await browser.close()
if (failures.length > 0) process.exit(1)
