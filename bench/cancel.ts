/**
 * End-to-end cancellation in headless Chrome: the page bench/browser/cancel.ts
 * asks a real Effect `NodeHttpServer` (`GET /slow/:name`, a handler that waits
 * until it is interrupted) with Effect's fetch `HttpClient`. Removing the
 * component (query, resource, machine task) or navigating away from the route
 * (loaders) must interrupt the handler's fiber on the server. Exits 1 when one
 * is not interrupted within 2 s.
 * Usage: node bench/cancel.ts [--chrome=path]
 */
// Drives Playwright, whose API is Promises.
// @effect-diagnostics asyncFunction:skip-file
// @effect-diagnostics globalTimers:skip-file
// @effect-diagnostics newPromise:skip-file
// @effect-diagnostics nodeBuiltinImport:skip-file
import { createServer } from "node:http"
import { NodeHttpServer } from "@effect/platform-node"
import { Context, Effect, Exit, Layer, Schema, Scope } from "effect"
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http"
import { here, serve } from "./browser/serve.ts"

const started = new Set<string>()
const interrupted = new Set<string>()

const slow = HttpRouter.add(
  "GET",
  "/slow/:name",
  Effect.gen(function* () {
    const { name } = yield* HttpRouter.schemaPathParams(
      Schema.Struct({ name: Schema.String }),
    )
    started.add(name)
    return yield* Effect.never.pipe(
      Effect.onInterrupt(() => Effect.sync(() => interrupted.add(name))),
      Effect.as(HttpServerResponse.empty()),
    )
  }).pipe(Effect.orDie),
)

const scope = Scope.makeUnsafe()
const context = await Effect.runPromise(
  Layer.buildWithScope(
    HttpRouter.serve(Layer.mergeAll(slow, HttpRouter.cors()), {
      disableLogger: true,
      disableListenLog: true,
    }).pipe(
      Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0 })),
    ),
    scope,
  ),
)
const api = HttpServer.formatAddress(
  Context.get(context, HttpServer.HttpServer).address,
)

const failures: Array<string> = []
const until = async (ok: () => boolean, ms = 2000) => {
  for (let waited = 0; waited < ms; waited += 10) {
    if (ok()) return true
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return ok()
}
const expect = (ok: boolean, what: string) => {
  process.stdout.write(`${ok ? "ok  " : "FAIL"} ${what}\n`)
  if (!ok) failures.push(what)
}

const served = await serve(
  here("./vite.config.ts"),
  here("../../node_modules/.cache/bench-cancel"),
)
try {
  const page = await served.browser.newPage()
  await page.goto(`${served.url}/cancel.html?api=${encodeURIComponent(api)}`)
  const names = ["query", "resource", "task", "loader-query", "loader"]
  expect(
    await until(() => names.every((name) => started.has(name))),
    `every request reached the server (${[...started].join(", ")})`,
  )
  for (const part of ["query", "resource", "task"]) {
    await page.click(`#hide-${part}`)
    expect(
      await until(() => interrupted.has(part)),
      `removing the ${part} component interrupts its handler on the server`,
    )
  }
  await page.click("#go-home")
  await page.waitForSelector("#home")
  for (const name of ["loader-query", "loader"])
    expect(
      await until(() => interrupted.has(name)),
      `navigating away interrupts the ${name} handler on the server`,
    )
} finally {
  await served.close()
  await Effect.runPromise(Scope.close(scope, Exit.void))
}
if (failures.length > 0) process.exit(1)
