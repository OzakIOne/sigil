import { it } from "@effect/vitest"
import { Context, Effect, Exit, Logger, Scope } from "effect"
import { expect } from "vitest"
import {
  type Child,
  component,
  For,
  h,
  hydrate,
  type ServicesOf,
  Show,
} from "sigil/dom"
import { signal } from "sigil/signal"
import { renderToString } from "sigil/tree"

/** The server's HTML for `app()`, parsed into a container as a browser would. */
const serve = Effect.fnUntraced(function* <C extends Child>(
  app: () => C,
): Effect.fn.Return<
  { readonly container: HTMLElement; readonly html: string },
  never,
  Exclude<ServicesOf<C>, Scope.Scope>
> {
  const html = yield* renderToString(app())
  const container = document.createElement("div")
  container.innerHTML = html
  return { container, html }
})

const nodesOf = (container: Node): Array<Node> => {
  const out: Array<Node> = []
  const walker = document.createTreeWalker(container, 0x1 | 0x4)
  while (walker.nextNode()) out.push(walker.currentNode)
  return out
}

/** The same nodes, by identity (`toEqual` compares DOM nodes by structure). */
const expectSame = (
  actual: ArrayLike<Node>,
  expected: ReadonlyArray<Node | undefined>,
) => {
  expect(actual.length).toBe(expected.length)
  expected.forEach((node, i) => expect(actual[i]).toBe(node))
}

it.effect(
  "adopts the server's elements and text, attaches handlers and updates in place",
  () =>
    Effect.gen(function* () {
      const count = signal(0)
      const app = () =>
        h.div(
          { class: "app", id: "root" },
          h.button({ onClick: () => count.update((n) => n + 1) }, "add"),
          h.p("count: ", count),
        )
      const { container, html } = yield* serve(app)
      expect(html).toBe(
        '<div class="app" id="root"><button>add</button><p>count: 0</p></div>',
      )
      const before = nodesOf(container)
      yield* hydrate(app(), container)
      expect(before.every((node) => container.contains(node))).toBe(true)
      expect(container.innerHTML).toBe(`<!--sigil-->${html}<!--/sigil-->`)
      const p = container.querySelector("p")!
      const value = p.childNodes[1]!
      container.querySelector("button")!.click()
      expect(p.textContent).toBe("count: 1")
      expect(p.childNodes[1]).toBe(value)
      expect(p.firstChild).toBe(before.at(-1))
    }).pipe(Effect.scoped),
)

it.effect("splits adjacent text the HTML parser merged", () =>
  Effect.gen(function* () {
    const b = signal("b")
    const empty = signal("")
    const app = () =>
      h.div(
        h.p("a", () => b(), "c"),
        h.p("x", () => empty()),
      )
    const { container, html } = yield* serve(app)
    expect(html).toBe("<div><p>abc</p><p>x</p></div>")
    const [first, second] = Array.from(container.querySelectorAll("p"))
    const merged = first!.firstChild
    yield* hydrate(app(), container)
    expect(first!.firstChild).toBe(merged)
    expect(first!.childNodes.length).toBe(3)
    const middle = first!.childNodes[1]
    b.set("B")
    expect(first!.textContent).toBe("aBc")
    expect(first!.childNodes[1]).toBe(middle)
    empty.set("y")
    expect(second!.textContent).toBe("xy")
    expect(container.querySelectorAll("p")[1]).toBe(second)
  }).pipe(Effect.scoped),
)

it.effect("adopts a For list, then reorders and appends its rows", () =>
  Effect.gen(function* () {
    const items = signal(["a", "b", "c"])
    const pairs = signal([
      { k: "x", v: "1" },
      { k: "y", v: "2" },
    ])
    const app = () =>
      h.div(
        h.ul(For({ each: items, children: (item) => h.li(item) })),
        h.p(
          For({
            each: pairs,
            key: (pair) => pair.k,
            children: (pair) => [h.b(pair.k), h.i(pair.v)],
          }),
        ),
      )
    const { container, html } = yield* serve(app)
    expect(html).toBe(
      "<div><ul><!--for--><li>a</li><li>b</li><li>c</li><!--/for--></ul>" +
        "<p><!--for--><!--(--><b>x</b><i>1</i><!--)--><!--(--><b>y</b><i>2</i><!--)--><!--/for--></p></div>",
    )
    const [a, b, c] = Array.from(container.querySelectorAll("li"))
    const [x, y] = Array.from(container.querySelectorAll("b"))
    yield* hydrate(app(), container)
    expectSame(container.querySelectorAll("li"), [a, b, c])
    items.set(["c", "a", "b", "d"])
    expectSame(Array.from(container.querySelectorAll("li")).slice(0, 3), [
      c,
      a,
      b,
    ])
    expect(container.querySelector("ul")!.textContent).toBe("cabd")
    pairs.set([...pairs.peek()].reverse())
    expectSame(container.querySelectorAll("b"), [y, x])
    expect(container.querySelector("p")!.textContent).toBe("y2x1")
  }).pipe(Effect.scoped),
)

it.effect("adopts a Show branch, then switches it", () =>
  Effect.gen(function* () {
    const open = signal(false)
    const app = () =>
      h.div(
        Show({ when: open, children: h.b("yes"), fallback: h.i("no") }),
        h.span("after"),
      )
    const { container, html } = yield* serve(app)
    expect(html).toBe("<div><!--[--><i>no</i><!--]--><span>after</span></div>")
    const no = container.querySelector("i")
    const after = container.querySelector("span")
    yield* hydrate(app(), container)
    expect(container.querySelector("i")).toBe(no)
    open.set(true)
    expect(container.querySelector("div")!.textContent).toBe("yesafter")
    expect(container.querySelector("span")).toBe(after)
    open.set(false)
    expect(container.querySelector("div")!.textContent).toBe("noafter")
  }).pipe(Effect.scoped),
)

class Theme extends Context.Service<Theme, { readonly name: string }>()(
  "test/hydrate/Theme",
) {}

it.effect(
  "adopts nested components with Effect bodies and services, and disposes with its Scope",
  () =>
    Effect.gen(function* () {
      let closed = 0
      const Counter = component((props: { readonly label: string }) =>
        Effect.gen(function* () {
          const theme = yield* Theme
          yield* Effect.addFinalizer(() => Effect.sync(() => closed++))
          const clicks = signal(0)
          return h.button(
            { class: theme.name, onClick: () => clicks.update((n) => n + 1) },
            props.label,
            ": ",
            clicks,
          )
        }),
      )
      const Panel = component(() =>
        Effect.gen(function* () {
          const theme = yield* Theme
          return h.section(
            h.h2(theme.name),
            Counter({ label: "one" }),
            Counter({ label: "two" }),
          )
        }),
      )
      const { container, html } = yield* serve(Panel).pipe(
        Effect.provideService(Theme, { name: "dark" }),
      )
      expect(html).toBe(
        '<section><h2>dark</h2><button class="dark">one: 0</button><button class="dark">two: 0</button></section>',
      )
      const before = nodesOf(container)
      const [one, two] = Array.from(container.querySelectorAll("button"))
      expect(closed).toBe(2)
      closed = 0
      const scope = yield* Scope.make()
      yield* hydrate(Panel(), container).pipe(
        Scope.provide(scope),
        Effect.provideService(Theme, { name: "dark" }),
      )
      expect(before.every((node) => container.contains(node))).toBe(true)
      two!.click()
      two!.click()
      expect(two!.textContent).toBe("two: 2")
      expect(one!.textContent).toBe("one: 0")
      expect(container.querySelectorAll("button")[1]).toBe(two)
      yield* Scope.close(scope, Exit.void)
      expect(closed).toBe(2)
      expect(container.childNodes.length).toBe(0)
    }),
)

it.effect("a mismatch warns once, then renders the view from scratch", () =>
  Effect.gen(function* () {
    const logs: Array<string> = []
    const text = signal("a")
    const { container } = yield* serve(() => h.div(h.p("server"), h.p("extra")))
    yield* hydrate(h.div(h.span(text), h.p("client")), container).pipe(
      Effect.provide(
        Logger.layer([
          Logger.make(({ message }) => {
            logs.push([message].flat().join(" "))
          }),
        ]),
      ),
    )
    expect(logs).toEqual([
      "sigil: hydration mismatch, expected <span>, found <p>; rendering again",
    ])
    expect(container.innerHTML).toBe(
      "<!--sigil--><div><span>a</span><p>client</p></div><!--/sigil-->",
    )
    text.set("b")
    expect(container.querySelector("span")!.textContent).toBe("b")
  }).pipe(Effect.scoped),
)

it.effect("extra server nodes are a mismatch", () =>
  Effect.gen(function* () {
    const logs: Array<string> = []
    const { container } = yield* serve(() => h.ul(h.li("a"), h.li("b")))
    yield* hydrate(h.ul(h.li("a")), container).pipe(
      Effect.provide(
        Logger.layer([
          Logger.make(({ message }) => {
            logs.push([message].flat().join(" "))
          }),
        ]),
      ),
    )
    expect(logs).toEqual([
      "sigil: hydration mismatch, expected <!--/sigil-->, found <li>; rendering again",
    ])
    expect(container.innerHTML).toBe(
      "<!--sigil--><ul><li>a</li></ul><!--/sigil-->",
    )
  }).pipe(Effect.scoped),
)
