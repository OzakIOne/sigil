import { Effect, Stream } from "effect"
import { paint, readKeys, renderTerminal } from "@sigil/terminal"
import { renderTree } from "sigil/tree"
import { App } from "./app.ts"

const width = Math.min(process.stdout.columns ?? 72, 72)

if (process.argv.includes("--once")) {
  const ansi = process.stdout.isTTY === true
  // Not runSync: closing the Scope stops the machines' actors, which is asynchronous.
  void Effect.runPromise(
    Effect.scoped(
      Effect.map(renderTree(App({ keys: Stream.empty })), (root) =>
        process.stdout.write(`${paint(root, width, { ansi }).join("\n")}\n`),
      ),
    ),
  )
} else {
  const keys = readKeys(process.stdin)
  Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        yield* renderTerminal(App({ keys }), {
          stdout: process.stdout,
          stdin: process.stdin,
          width,
        })
        yield* keys.pipe(
          Stream.takeUntil(
            (key) => key.key === "q" || (key.ctrl && key.key === "c"),
          ),
          Stream.runDrain,
        )
      }),
    ),
  )
}
