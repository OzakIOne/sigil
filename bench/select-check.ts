/**
 * `<select value>` in headless Chrome (bench/browser/select.ts): after a pick,
 * the select is removed and mounted again and must show the picked option;
 * a select whose value names an option added later must show it once added.
 * Exits 1 on a failed check.
 * Usage: node bench/select-check.ts [--chrome=path]
 */
// Drives Vite and Playwright, whose APIs are Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalConsole:skip-file
import { sigil } from "@sigil/vite"
import { chromium } from "playwright-core"
import { build, type Rolldown } from "vite"

const chrome =
  process.argv.find((a) => a.startsWith("--chrome="))?.split("=")[1] ??
  "/etc/profiles/per-user/neolectron/bin/google-chrome"

const failures: Array<string> = []
const expect = (actual: unknown, wanted: unknown, what: string) => {
  const ok = actual === wanted
  process.stdout.write(
    `${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(actual)}`}\n`,
  )
  if (!ok) failures.push(what)
}

const built = (await build({
  configFile: false,
  logLevel: "silent",
  plugins: [sigil()],
  build: {
    write: false,
    rolldownOptions: {
      input: `${import.meta.dirname}/browser/select.ts`,
    },
  },
})) as Rolldown.RolldownOutput
const code = built.output.flatMap((o) => (o.type === "chunk" ? [o.code] : []))

const browser = await chromium.launch({ executablePath: chrome })
const page = await browser.newPage()
await page.setContent(
  `<div id="app"></div><script type="module">${code.join("\n")}</script>`,
)
await page.waitForSelector("#picker")
await page.selectOption("#picker", "l")
expect(await page.inputValue("#picker"), "l", "the pick shows")
await page.click("#toggle")
await page.waitForSelector("#picker", { state: "detached" })
await page.click("#toggle")
await page.waitForSelector("#picker")
expect(
  await page.inputValue("#picker"),
  "l",
  "mounted again, it shows the pick",
)
expect(
  await page.inputValue("#growing"),
  "",
  "while no option has its value, none",
)
await page.click("#add")
await page.waitForSelector("#growing option[value=l]", { state: "attached" })
expect(await page.inputValue("#growing"), "l", "its option added, the value")
await browser.close()
if (failures.length > 0) process.exit(1)
