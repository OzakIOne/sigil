/**
 * Builds a Vite config into `outDir`, serves it with `vite preview` on a free
 * port and launches headless Chrome with a CDP session per page. Shared by
 * bench/leaks.ts, bench/memory.ts, bench/kit-a11y.ts and bench/webmcp.ts;
 * `args` are more Chrome flags.
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
import { chromium, type Browser } from "playwright-core"
import { createBuilder, preview } from "vite"

const flag = (name: string) =>
  process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.slice(name.length + 3)

export const chrome =
  flag("chrome") ?? "/etc/profiles/per-user/neolectron/bin/google-chrome"

export interface Served {
  readonly url: string
  readonly browser: Browser
  readonly close: () => Promise<void>
}

export const serve = async (
  configFile: string,
  outDir: string,
  root?: string,
  args: ReadonlyArray<string> = [],
): Promise<Served> => {
  // As `vite build`: every environment, so an app with a server entry gets its server too.
  const builder = await createBuilder({
    configFile,
    ...(root === undefined ? {} : { root }),
    logLevel: "warn",
    build: { outDir, emptyOutDir: true },
  })
  await builder.buildApp()
  const server = await preview({
    configFile,
    ...(root === undefined ? {} : { root }),
    logLevel: "warn",
    build: { outDir },
    preview: { port: 4300, strictPort: false, host: "127.0.0.1" },
  })
  const url = server.resolvedUrls?.local[0]
  if (url === undefined) throw new Error("vite preview has no local URL")
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ["--js-flags=--expose-gc", "--enable-precise-memory-info", ...args],
  })
  return {
    url: url.replace(/\/$/, ""),
    browser,
    close: async () => {
      await browser.close()
      await server.close()
    },
  }
}

export const here = (path: string) => new URL(path, import.meta.url).pathname
