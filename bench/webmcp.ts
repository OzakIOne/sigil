/**
 * WebMCP in Chrome: builds the notes example, opens it in headless Chrome with
 * WebMCP on (`--enable-features=WebMCP`, Chrome's `document.modelContext`),
 * and acts as an in-page agent with `getTools` and `executeTool`: navigates,
 * adds a note through the machine's `run` tool, sends invalid input, and
 * checks that leaving a page unregisters its tools. Exits 1 on a failed check.
 * Usage: node bench/webmcp.ts [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalTimers:skip-file
// @effect-diagnostics newPromise:skip-file
// @effect-diagnostics globalJson:skip-file
import type { Page } from "playwright-core"
import { here, serve } from "./browser/serve.ts"

const failures: Array<string> = []
const expect = (ok: boolean, what: string) => {
  process.stdout.write(`${ok ? "ok  " : "FAIL"} ${what}\n`)
  if (!ok) failures.push(what)
}

interface Agent {
  readonly tools: () => Promise<ReadonlyArray<string>>
  /** Executes a tool the page registered; the result is the JSON string Chrome returns, parsed. */
  readonly call: (name: string, input: object) => Promise<unknown>
}

const agent = (page: Page): Agent => ({
  tools: () =>
    page.evaluate(async () => {
      const modelContext = (
        document as never as {
          modelContext: { getTools: () => Promise<Array<{ name: string }>> }
        }
      ).modelContext
      return (await modelContext.getTools()).map((tool) => tool.name).sort()
    }),
  call: async (name, input) =>
    JSON.parse(
      await page.evaluate(
        async ([name, input]) => {
          const modelContext = (
            document as never as {
              modelContext: {
                getTools: () => Promise<Array<{ name: string }>>
                executeTool: (tool: unknown, input: object) => Promise<string>
              }
            }
          ).modelContext
          const tool = (await modelContext.getTools()).find(
            (t) => t.name === name,
          )
          if (tool === undefined) return JSON.stringify({ missing: name })
          return modelContext.executeTool(tool, input)
        },
        [name, input] as const,
      ),
    ) as unknown,
})

const waitFor = async (f: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await f()) return true
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}

const run = async (page: Page) => {
  await page.goto(`${served.url}/`)
  const supported = await page.evaluate(() => "modelContext" in document)
  expect(supported, "Chrome exposes document.modelContext")
  if (!supported) return
  const { tools, call } = agent(page)
  expect(
    await waitFor(async () => (await tools()).includes("navigate")),
    "the router registered `navigate`",
  )
  const opened = (await call("navigate", { route: "/notes" })) as {
    structuredContent?: { href?: string }
  }
  expect(
    opened.structuredContent?.href === "/notes" &&
      new URL(page.url()).pathname === "/notes",
    `navigate opened /notes (${JSON.stringify(opened)})`,
  )
  expect(
    await waitFor(async () => (await tools()).includes("add-note.run")),
    "the notes page registered `add-note.run` when it mounted",
  )
  const items = () =>
    page
      .locator("aside li")
      .evaluateAll((lis) => lis.map((li) => li.textContent))
  const before = await items()
  const added = (await call("add-note.run", { title: "From Chrome" })) as {
    structuredContent?: { state?: { _tag?: string } }
  }
  expect(
    added.structuredContent?.state?._tag === "Done",
    `add-note.run waited for the task and returned Done (${JSON.stringify(added)})`,
  )
  expect(
    await waitFor(async () => (await items()).includes("From Chrome")),
    `the new note is in the list (${JSON.stringify(before)} → ${JSON.stringify(await items())})`,
  )
  const invalid = (await call("add-note.run", { title: 5 })) as {
    isError?: boolean
    content?: Array<{ text: string }>
  }
  expect(
    invalid.isError === true &&
      invalid.content?.[0]?.text.startsWith(
        "Invalid input for add-note.run",
      ) === true,
    `invalid input is refused with the Schema's message (${JSON.stringify(invalid)})`,
  )
  await call("navigate", { route: "/settings" })
  expect(
    await waitFor(async () => {
      const now = await tools()
      return now.includes("account.Delete") && !now.includes("add-note.run")
    }),
    `leaving the notes page unregistered its tools (${JSON.stringify(await tools())})`,
  )
  const deleted = (await call("account.Delete", {})) as {
    structuredContent?: { state?: { value?: boolean } }
  }
  expect(
    deleted.structuredContent?.state?.value === true,
    `account.Delete sent the event (${JSON.stringify(deleted)})`,
  )
}

const served = await serve(
  here("../../examples/notes/vite.config.ts"),
  here("../../node_modules/.cache/bench-webmcp"),
  here("../../examples/notes"),
  ["--enable-features=WebMCP"],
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
  process.stderr.write(`${failures.length} WebMCP check(s) failed.\n`)
  process.exit(1)
}
