import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { readKeys, renderTerminal, type TerminalInput } from "@sigil/terminal"
import { App } from "../src/app.ts"

/** A stdin that types what the test says: the host and the app's key stream both read it. */
const fakeStdin = () => {
  const listeners = new Set<(chunk: { toString(): string }) => void>()
  const stdin: TerminalInput = {
    on: (_, listener) => listeners.add(listener),
    off: (_, listener) => listeners.delete(listener),
    resume: () => undefined,
    pause: () => undefined,
  }
  return { stdin, type: (text: string) => listeners.forEach((f) => f(text)) }
}

const keys: Record<string, string> = {
  ArrowRight: "\x1b[C",
  ArrowLeft: "\x1b[D",
  ArrowUp: "\x1b[A",
  ArrowDown: "\x1b[B",
}

it.live(
  "the tabs follow the arrow keys; the Todos panel adds, toggles and deletes",
  () =>
    Effect.gen(function* () {
      const { stdin, type } = fakeStdin()
      const terminal = yield* renderTerminal(App({ keys: readKeys(stdin) }), {
        stdout: { write: () => undefined },
        stdin,
        width: 40,
      })
      const press = (...names: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          for (const name of names) {
            type(keys[name] ?? name)
            yield* Effect.sleep("2 millis")
          }
        })
      const todos = () =>
        terminal
          .frame()
          .filter((line) => line.includes("["))
          .map((line) => line.replace(/[│]/g, "").trim())
      // The terminal host focuses the selected tab, so the arrows reach the tab list.
      expect(terminal.focused()).toMatch(/:trigger-Overview$/)
      yield* press("ArrowRight", "ArrowRight")
      expect(terminal.focused()).toMatch(/:trigger-Todos$/)
      expect(todos()).toEqual([
        "[x] Port the renderer",
        "[ ] Paint with ANSI",
        "[ ] Ship the demo",
      ])
      // Add selects the new todo; space toggles it; d deletes it and selects the last one left.
      yield* press("a", " ")
      expect(todos().at(-1)).toBe("[x] Todo #4")
      yield* press("ArrowUp", "d")
      expect(todos()).toEqual([
        "[x] Port the renderer",
        "[ ] Paint with ANSI",
        "[x] Todo #4",
      ])
    }).pipe(Effect.scoped),
)
