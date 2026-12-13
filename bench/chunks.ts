/**
 * Does splitting the notes app by route help? Builds it twice, as written
 * (`Route.lazy` per page) and eager (every page imported up front), serves
 * each with `vite preview` (the app's server entry renders every page), and
 * loads URLs in headless Chrome: JS bytes fetched, time until the page's
 * content is shown, and whether hovering a link fetches the next page's chunk
 * before the click.
 * Usage: node bench/chunks.ts [--runs=7] [--out=dir for the two builds]
 */
import { gzipSync } from "node:zlib"
import { chromium } from "playwright-core"
import { createBuilder, type Plugin, preview } from "vite"

const runs = Number(
  process.argv.find((a) => a.startsWith("--runs="))?.slice(7) ?? 7,
)
const root = new URL("../examples/notes/", import.meta.url).pathname
const configFile = `${root}vite.config.ts`

/** Rewrites `Route.lazy(() => import("./pages/X.tsx"))` into a static import. */
const eager = (): Plugin => ({
  name: "bench-eager-routes",
  enforce: "pre",
  transform: (code, id) => {
    if (!id.endsWith("/routes.tsx")) return undefined
    const imports: Array<string> = []
    const out = code.replace(
      /Route\.lazy\(\(\) => import\("(\.\/pages\/[^"]+)"\)\)/g,
      (_, path: string) => {
        const name = `Eager${imports.length}`
        imports.push(`import * as ${name} from "${path}"`)
        return `Route.lazy(() => Promise.resolve(${name}))`
      },
    )
    return { code: `${imports.join("\n")}\n${out}`, map: null }
  },
})

const variants = { split: [] as Array<Plugin>, eager: [eager()] }
// Inside the app's node_modules: the server build imports its packages.
const scratch =
  process.argv.find((a) => a.startsWith("--out="))?.slice(6) ??
  `${root}node_modules/.bench`

interface Load {
  readonly js: number
  readonly jsGzip: number
  readonly files: number
  readonly firstRenderMs: number
}

const median = (xs: Array<number>) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

const browser = await chromium.launch({
  executablePath: "/etc/profiles/per-user/neolectron/bin/google-chrome",
  headless: true,
})
const rows: Array<string> = []
for (const [name, plugins] of Object.entries(variants)) {
  const outDir = `${scratch}/sigil-chunks-${name}`
  // The notes app is server-rendered (`sigil({ server })`): build the client
  // and the server environments, as `vite build` does.
  const builder = await createBuilder({
    root,
    configFile,
    logLevel: "silent",
    plugins,
    build: { outDir, emptyOutDir: true },
  })
  await builder.buildApp()
  const server = await preview({
    root,
    configFile,
    logLevel: "silent",
    build: { outDir },
    preview: { port: 4180, strictPort: true },
  })
  const base = "http://localhost:4180"
  for (const [label, path, ready] of [
    ["/ (home)", "/", "h1"],
    ["/settings", "/settings", "[role=tablist]"],
  ] as const) {
    const samples: Array<Load> = []
    for (let i = 0; i < runs; i++) {
      const context = await browser.newContext()
      const page = await context.newPage()
      const bodies: Array<Promise<Buffer>> = []
      page.on("response", (r) => {
        if (r.url().endsWith(".js")) bodies.push(r.body())
      })
      const start = performance.now()
      await page.goto(base + path)
      await page.waitForSelector(ready)
      const firstRenderMs = performance.now() - start
      await page.waitForLoadState("networkidle")
      const all = await Promise.all(bodies)
      samples.push({
        js: all.reduce((n, b) => n + b.length, 0),
        jsGzip: all.reduce((n, b) => n + gzipSync(b).length, 0),
        files: all.length,
        firstRenderMs,
      })
      await context.close()
    }
    const s = samples[0]!
    rows.push(
      `| ${name} | ${label} | ${s.files} | ${(s.js / 1024).toFixed(1)} kB | ${(s.jsGzip / 1024).toFixed(1)} kB | ${median(samples.map((x) => x.firstRenderMs)).toFixed(0)} ms |`,
    )
  }
  // Hover preload: from /, does hovering Settings fetch its chunk before the click?
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(base + "/")
  await page.waitForSelector("h1")
  await page.waitForLoadState("networkidle")
  const fetched: Array<string> = []
  page.on("request", (r) => {
    if (r.url().endsWith(".js")) fetched.push(r.url().split("/").pop()!)
  })
  await page.hover("a[href='/settings']")
  await page.waitForTimeout(400)
  const onHover = [...fetched]
  const start = performance.now()
  await page.click("a[href='/settings']")
  await page.waitForSelector("[role=tablist]")
  const clickToRender = performance.now() - start
  rows.push(
    `| ${name} | hover then click Settings | ${onHover.length} fetched on hover (${onHover.join(", ") || "none"}) | | | click→render ${clickToRender.toFixed(0)} ms |`,
  )
  await context.close()
  await server.close()
}
await browser.close()
process.stdout.write(
  [
    `| build | load | JS files | JS raw | JS gzip | first render (median of ${runs}) |`,
    "|---|---|---:|---:|---:|---:|",
    ...rows,
  ].join("\n") + "\n",
)
