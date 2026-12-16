/**
 * The page's head in Chrome on the notes example's `vite dev` server: the
 * server writes the routes' `meta` (title, description, canonical, JSON-LD)
 * in the page, and navigations keep `document.head` in sync.
 * Usage: node bench/head-notes.ts
 */
// Drives Playwright and Vite, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics-next-line nodeBuiltinImport:off -- a script that runs a dev server
import path from "node:path"
import { chromium } from "playwright-core"
import { createServer } from "vite"

const root = path.resolve(import.meta.dirname, "../examples/notes")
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
const head = (page: import("playwright-core").Page) =>
  page.evaluate(() => ({
    title: document.title,
    description: document
      .querySelector('meta[name="description"]')
      ?.getAttribute("content"),
    canonical: Array.from(
      document.querySelectorAll('link[rel="canonical"]'),
      (link) => link.getAttribute("href"),
    ),
    jsonLd: Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
      (script) => JSON.parse(script.textContent!) as { "@type": string },
    ).map((entry) => entry["@type"]),
  }))
try {
  const page = await browser.newPage()
  const served = await (await page.request.get(`${url}notes/1`)).text()
  check(
    /<meta name="description" content="The note &quot;[^"]+&quot;\.">/.test(
      served,
    ),
    "the server writes the note's description, escaped",
  )
  check(
    served.includes('<link rel="canonical" href="/notes/1">'),
    "the server writes the canonical",
  )
  check(
    served.includes('<script type="application/ld+json">{"@context"'),
    "the server writes the JSON-LD",
  )

  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(`${url}notes/1`)
  await page.waitForLoadState("networkidle")
  const first = await head(page)
  check(
    first.description?.startsWith("The note") === true &&
      first.canonical.join() === "/notes/1" &&
      first.jsonLd.join() === "WebSite",
    `after start, one of each: ${JSON.stringify(first)}`,
  )

  await page.getByRole("link", { name: "Settings", exact: true }).click()
  await page.getByRole("heading", { name: "Settings" }).waitFor()
  const settings = await head(page)
  check(
    settings.title === "Settings" &&
      settings.description === "Notes that sync across tabs and devices." &&
      settings.canonical.length === 0 &&
      settings.jsonLd.join() === "WebSite",
    `a navigation updates the head: ${JSON.stringify(settings)}`,
  )
  await page.goBack()
  await page.waitForFunction(() =>
    document.querySelector('link[rel="canonical"]'),
  )
  const back = await head(page)
  check(
    back.canonical.join() === "/notes/1" &&
      back.description?.startsWith("The note") === true,
    `Back brings the note's head again: ${JSON.stringify(back)}`,
  )
  check(errors.length === 0, `no page errors ${errors.join("; ")}`)
} finally {
  await browser.close()
  await server.close()
}
if (failures.length > 0) process.exit(1)
