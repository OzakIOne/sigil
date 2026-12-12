import { Effect, Exit, Scope } from "effect"
import { describe, expect, it } from "vitest"
import { For, render, Show, type ServiceFreeChild } from "sigil/dom"
// test driver: these tests exercise the renderer, fed by a plain signal
import { signal } from "../src/signal/core.ts"

/** JSX may hold Effect component bodies, so it renders with `render`. */
const renderJsx = (child: ServiceFreeChild, container: Node) => {
  const scope = Scope.makeUnsafe()
  Effect.runSync(render(child, container).pipe(Scope.provide(scope)))
  return () => Effect.runSync(Scope.close(scope, Exit.void))
}

describe("dom", () => {
  it("updates a text binding in place without rebuilding the element", () => {
    const count = signal(0)
    const container = document.createElement("div")
    renderJsx(
      <p class={() => (count() > 0 ? "on" : "off")}>Count: {count}</p>,
      container,
    )
    const p = container.querySelector("p")!
    expect(p.textContent).toBe("Count: 0")
    count.set(5)
    expect(container.querySelector("p")).toBe(p)
    expect(p.textContent).toBe("Count: 5")
    expect(p.className).toBe("on")
  })

  it("keeps keyed rows and their DOM when the list is reordered", () => {
    const items = signal([
      { id: 1, name: "a" },
      { id: 2, name: "b" },
      { id: 3, name: "c" },
    ])
    let built = 0
    const container = document.createElement("ul")
    renderJsx(
      <For each={items} key={(item) => item.id}>
        {(item) => {
          built++
          return <li>{item.name}</li>
        }}
      </For>,
      container,
    )
    const [first, second, third] = Array.from(container.querySelectorAll("li"))
    items.set([items.peek()[2]!, items.peek()[0]!, items.peek()[1]!])
    expect(Array.from(container.querySelectorAll("li"))).toEqual([
      third,
      first,
      second,
    ])
    expect(built).toBe(3)
    items.set(items.peek().filter((item) => item.id !== 1))
    expect(container.textContent).toBe("cb")
    expect(built).toBe(3)
  })

  it("removes nodes a nested region inserted after its parent was built", () => {
    const outer = signal("a")
    const inner = signal(1)
    const container = document.createElement("div")
    renderJsx(
      <div>
        {() =>
          outer() === "a" ? (
            () => (inner() === 1 ? <i>one</i> : <b>two</b>)
          ) : (
            <span>gone</span>
          )
        }
      </div>,
      container,
    )
    inner.set(2)
    expect(container.textContent).toBe("two")
    outer.set("b")
    expect(container.textContent).toBe("gone")
  })

  it("swaps branches with Show and disposes the hidden one", () => {
    const open = signal(false)
    const container = document.createElement("div")
    renderJsx(
      <Show when={open} fallback={<span>closed</span>}>
        <b>open</b>
      </Show>,
      container,
    )
    expect(container.textContent).toBe("closed")
    open.set(true)
    expect(container.textContent).toBe("open")
  })
})
