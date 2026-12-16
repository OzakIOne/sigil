/**
 * A server function with a file field in headless Chrome: builds
 * bench/upload, serves it with `vite preview`, and uploads a file through its
 * form with JavaScript off (the browser posts multipart/form-data, the server
 * answers 303 and the page shows the upload), then on (the machine's call
 * posts multipart to /_sigil/fn/uploadFile and the answer updates the page,
 * no reload). Exits 1 on a failed check.
 * Usage: node bench/upload-check.ts [--chrome=path]
 */
// Drives Vite and Playwright, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalConsole:skip-file
import { chromium } from "playwright-core"
import { createBuilder, preview } from "vite"

const chrome =
  process.argv.find((a) => a.startsWith("--chrome="))?.split("=")[1] ??
  "/etc/profiles/per-user/neolectron/bin/google-chrome"
const root = new URL("upload/", import.meta.url).pathname
const outDir = `${root}node_modules/.bench/upload-check`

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
  preview: { port: 4182, strictPort: true },
})
const browser = await chromium.launch({ executablePath: chrome })

for (const javaScriptEnabled of [false, true]) {
  const what = javaScriptEnabled ? "JS on" : "JS off"
  const context = await browser.newContext({ javaScriptEnabled })
  const page = await context.newPage()
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(String(error)))
  const posts: Array<string> = []
  page.on("request", (request) => {
    if (request.method() === "POST")
      posts.push(
        `${new URL(request.url()).pathname} ${request.headers()["content-type"]?.split(";")[0]}${request.headers()["x-sigil-call"] === undefined ? "" : " call"}`,
      )
  })
  const responses: Array<number> = []
  page.on("response", (response) => {
    if (response.request().method() === "POST")
      responses.push(response.status())
  })
  await page.goto("http://localhost:4182/")
  // With JavaScript off, evaluate still runs (Playwright's own); the mark shows a reload.
  await page.evaluate(() => {
    ;(window as unknown as { kept: boolean }).kept = true
  })
  expect(
    await page.getAttribute("form", "enctype"),
    "multipart/form-data",
    `${what}: the form's enctype is multipart`,
  )
  const caption = `photo ${what}`
  await page.fill('[aria-label="Caption"]', caption)
  await page.setInputFiles('[aria-label="File"]', {
    name: "hello.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(`bytes ${what}`),
  })
  await page.click("button")
  const line = `${caption}: hello.txt text/plain bytes ${what}`
  await page.waitForSelector(`li:text-is("${line}")`)
  expect(true, true, `${what}: the page shows the uploaded file's bytes`)
  expect(
    posts,
    [
      javaScriptEnabled
        ? "/_sigil/fn/uploadFile multipart/form-data call"
        : "/_sigil/fn/uploadFile multipart/form-data",
    ],
    `${what}: one multipart post to the function`,
  )
  expect(
    responses,
    [javaScriptEnabled ? 200 : 303],
    `${what}: answered ${javaScriptEnabled ? "with the call's result" : "with a 303"}`,
  )
  if (javaScriptEnabled)
    expect(
      await page.evaluate(() => (window as unknown as { kept?: boolean }).kept),
      true,
      `${what}: no reload`,
    )
  expect(errors, [], `${what}: no page error`)
  await context.close()
}

await browser.close()
await server.close()
if (failures.length > 0) process.exit(1)
