/**
 * `@sigil/style` in headless Chrome: builds packages/style/test/app (one card
 * and label, compiled by `sigil({ style })`, drawn by sigil's DOM host) and
 * checks the computed styles, then the dark theme; then serves the built
 * notes example (`pnpm build` first) and checks its page is styled by the
 * examples' design system. Exits 1 on a failed check.
 * Usage: node bench/style-check.ts [--chrome=path] [--screenshot=file.png]
 */
// Drives Vite and Playwright, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalConsole:skip-file
import { css } from "../packages/style/test/app/design.ts"
import { sigil } from "@sigil/vite"
import { chromium, type Page } from "playwright-core"
import { build, preview, type Rolldown } from "vite"

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1]
const chrome =
  arg("chrome") ?? "/etc/profiles/per-user/neolectron/bin/google-chrome"
const screenshot = arg("screenshot")

const failures: Array<string> = []
const expect = (actual: unknown, wanted: unknown, what: string) => {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted)
  process.stdout.write(
    `${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(actual)}`}\n`,
  )
  if (!ok) failures.push(what)
}

const computed = (page: Page, selector: string, props: Array<string>) =>
  page.$eval(
    selector,
    (el, props) => {
      const style = getComputedStyle(el)
      return Object.fromEntries(
        props.map((p) => [p, style.getPropertyValue(p)]),
      )
    },
    props,
  )

const app = `${import.meta.dirname}/../packages/style/test/app`
const built = (await build({
  configFile: false,
  logLevel: "silent",
  root: app,
  plugins: [sigil({ style: css })],
  build: { write: false, rolldownOptions: { input: `${app}/main.ts` } },
})) as Rolldown.RolldownOutput
const code = built.output.flatMap((o) => (o.type === "chunk" ? [o.code] : []))
const sheet = built.output.flatMap((o) =>
  o.type === "asset" && o.fileName.endsWith(".css") ? [String(o.source)] : [],
)

const browser = await chromium.launch({ executablePath: chrome })
try {
  const page = await browser.newPage()
  await page.setContent(
    `<!doctype html><style>${sheet.join("")}</style><body><script type="module">${code.join("")}</script></body>`,
  )
  await page.waitForSelector("#label")
  expect(
    await computed(page, "#card", [
      "display",
      "flex-direction",
      "gap",
      "padding-top",
      "border-top-left-radius",
      "border-top",
    ]),
    {
      display: "flex",
      "flex-direction": "row",
      gap: "8px",
      "padding-top": "8px",
      "border-top-left-radius": "6px",
      "border-top": "1px solid rgb(34, 211, 238)",
    },
    "the card's frame and layout",
  )
  expect(
    await computed(page, "#label", ["color", "font-weight"]),
    { color: "rgb(15, 17, 21)", "font-weight": "600" },
    "the label's text",
  )
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-theme", "dark"),
  )
  expect(
    await computed(page, "#label", ["color"]),
    { color: "rgb(255, 255, 255)" },
    "the label under the dark theme",
  )

  const server = await preview({
    root: `${import.meta.dirname}/../examples/notes`,
    configFile: false,
    logLevel: "silent",
    preview: { port: 0 },
  })
  try {
    const url = server.resolvedUrls?.local[0]
    if (url === undefined) throw new Error("the notes preview has no URL")
    await page.goto(url)
    await page.waitForSelector("header nav a")
    expect(
      await computed(page, "body", [
        "margin-top",
        "background-color",
        "color",
        "font-family",
      ]),
      {
        "margin-top": "0px",
        "background-color": "rgb(250, 250, 250)",
        color: "rgb(29, 29, 31)",
        "font-family": "system-ui, sans-serif",
      },
      "notes: the body defaults",
    )
    expect(
      await computed(page, "header", [
        "display",
        "align-items",
        "border-bottom",
        "padding-top",
      ]),
      {
        display: "flex",
        "align-items": "center",
        "border-bottom": "1px solid rgb(228, 228, 231)",
        "padding-top": "16px",
      },
      "notes: the header",
    )
    if (screenshot !== undefined) await page.screenshot({ path: screenshot })
  } finally {
    await server.close()
  }
} finally {
  await browser.close()
}

if (failures.length > 0) process.exit(1)
