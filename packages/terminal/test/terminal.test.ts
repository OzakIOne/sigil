import { Effect, Schema, Stream } from "effect"
import { it } from "@effect/vitest"
import { Event, Machine, State } from "effect-machine"
import { describe, expect } from "vitest"
import { Tabs } from "@sigil/kit"
import {
  paint,
  parseKeys,
  readKeys,
  renderTerminal,
  t,
  type TerminalInput,
} from "@sigil/terminal"
import { useMachine } from "sigil/machine"
import { component, type View } from "sigil/render"
import { renderTree, renderTreeUnsafe } from "sigil/tree"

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

describe("paint", () => {
  it("lays out borders, rows and columns", () => {
    const { root } = renderTreeUnsafe(
      t.box(
        { border: "round", title: "Hi", paddingX: 1 },
        t.box(
          { direction: "row", gap: 1 },
          t.text("a"),
          t.spacer(),
          t.text("right"),
        ),
        t.box({ border: "single" }, t.text("one\ntwo")),
      ),
    )
    expect(paint(root, 16, { ansi: false })).toEqual([
      "╭─ Hi ─────────╮",
      "│ a      right │",
      "│ ┌──────────┐ │",
      "│ │one       │ │",
      "│ │two       │ │",
      "│ └──────────┘ │",
      "╰──────────────╯",
    ])
  })

  it("shares free width between flexible boxes and emits SGR codes", () => {
    const { root } = renderTreeUnsafe(
      t.box(
        { direction: "row" },
        t.box({ border: "single" }, t.text("x")),
        t.box(
          { border: "single" },
          t.text(
            { bold: true, color: "red" },
            "y",
            t.text({ inverse: true }, "z"),
          ),
        ),
      ),
    )
    const lines = paint(root, 10)
    expect(lines[1]).toBe("│x  ││\x1b[1;31my\x1b[0m\x1b[1;7;31mz\x1b[0m │")
  })

  it("types children by the terminal content model", () => {
    // @ts-expect-error a box holds views, not bare text
    t.box("text")
    // @ts-expect-error text holds strings and text runs, not boxes
    t.text(t.box())
    // @ts-expect-error unknown style
    t.text({ blink: true }, "x")
    expect(parseKeys("\x1b[Cq\x03")).toEqual([
      { key: "ArrowRight", ctrl: false },
      { key: "q", ctrl: false },
      { key: "c", ctrl: true },
    ])
  })
})

const CountState = State({ Counted: { n: Schema.Number } })
const CountEvent = Event({ Set: { n: Schema.Number } })
const counter = Machine.make({
  state: CountState,
  event: CountEvent,
  initial: (n: number) => CountState.Counted({ n }),
}).on(CountState.Counted, CountEvent.Set, ({ event }) =>
  CountState.Counted({ n: event.n }),
)

/** A view of a counter machine's state; `set` sends it events. */
const counted = (initial: number, view: (n: () => number) => View<"box">) => {
  let send!: (n: number) => void
  const Counter = component(() =>
    Effect.gen(function* () {
      const count = yield* useMachine(counter, { input: initial })
      send = (n) => count.send(CountEvent.Set({ n }))
      return view(count.select((s) => s.n))
    }),
  )
  return { view: Counter(), set: (n: number) => send(n) }
}

describe("reactivity", () => {
  it.effect("repaints when a machine's state changes", () =>
    Effect.gen(function* () {
      const count = counted(1, (n) =>
        t.box(
          { border: "single" },
          t.text(() => `count ${n()}`),
        ),
      )
      const root = yield* renderTree(count.view)
      expect(paint(root, 11, { ansi: false })[1]).toBe("│count 1  │")
      count.set(42)
      expect(paint(root, 11, { ansi: false })[1]).toBe("│count 42 │")
    }).pipe(Effect.scoped),
  )

  it.live(
    "coalesces writes into one redraw that rewrites changed lines only",
    () =>
      Effect.gen(function* () {
        const writes: Array<string> = []
        const stdout = {
          columns: 12,
          rows: 10,
          write: (chunk: string) => writes.push(chunk),
        }
        const count = counted(0, (n) =>
          t.box(
            t.text("static"),
            t.text(() => `n=${n()}`),
          ),
        )
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* renderTerminal(count.view, { stdout })
            writes.length = 0
            for (let i = 1; i <= 5; i++) count.set(i)
            yield* Effect.sleep("5 millis")
          }),
        )
        expect(writes[0]).toBe("\x1b[2;1Hn=5         \x1b[K")
        expect(writes.at(-1)).toBe("\x1b[0m\x1b[?25h\x1b[?1049l")
        expect(writes).toHaveLength(2)
      }),
  )
})

describe("kit machines in the terminal", () => {
  const panels = ["One", "Two", "Three"]
  const App = component(
    (props: { readonly keys: Stream.Stream<{ readonly key: string }> }) =>
      Effect.gen(function* () {
        const tabs = yield* useMachine(
          Tabs.machine,
          Tabs.setup({ values: panels }),
        )
        const api = Tabs.connect(tabs)
        yield* Effect.forkScoped(
          Stream.runForEach(props.keys, ({ key }) =>
            Effect.sync(() => {
              if (key === "ArrowRight")
                tabs.send(Tabs.TabsEvent.Move({ by: "next" }))
              if (key === "ArrowLeft")
                tabs.send(Tabs.TabsEvent.Move({ by: "previous" }))
            }),
          ),
        )
        return t.box(
          ...panels.map((panel) =>
            t.box({ bind: api.content(panel) }, t.text(`panel ${panel}`)),
          ),
        )
      }),
  )

  it.live("switches the visible panel on simulated arrow keys", () =>
    Effect.gen(function* () {
      const { stdin, type } = fakeStdin()
      const terminal = yield* renderTerminal(App({ keys: readKeys(stdin) }), {
        stdout: { write: () => undefined },
        stdin,
        width: 12,
      })
      yield* Effect.sleep("1 millis")
      expect(terminal.frame()).toEqual(["panel One   "])
      type("\x1b[C")
      yield* Effect.sleep("1 millis")
      expect(terminal.frame()).toEqual(["panel Two   "])
      type("\x1b[D\x1b[D")
      yield* Effect.sleep("1 millis")
      expect(terminal.frame()).toEqual(["panel Three "])
    }),
  )
})
