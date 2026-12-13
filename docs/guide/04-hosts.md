# Hosts

A view does not know where it renders. A **host** builds and updates the real nodes; the DOM is one host
among several.

```ts snippets/hosts.test.ts
const Card = (title: string) =>
  h.article({ class: "card" }, h.h2(title), h.p("Same view, any host."))
```

```ts snippets/hosts.test.ts
expect(yield* renderToString(Card("Hosts"))).toBe(
  '<article class="card"><h2>Hosts</h2><p>Same view, any host.</p></article>',
)
```

```ts snippets/hosts.test.ts
const title = yield* useMachine(titled)
const root = yield* renderTree(h.h1(title.select((state) => state.value)))

title.send(titled.events.Rename({ text: "second" }))

expect(textOf(root)).toBe("second")
```

| Host                        | Package                              | Render with                       |
| --------------------------- | ------------------------------------ | --------------------------------- |
| DOM                         | `sigil/dom`                          | `render` (Effect), `renderUnsafe` |
| in-memory tree, HTML string | `sigil/tree`                         | `renderTree`, `renderToString`    |
| terminal                    | `@sigil/terminal`                    | `renderTerminal` (Effect)         |
| your own                    | implement `Host` (eleven operations) | `mount(host, view, container)`    |

Functions ending in `Unsafe` (`renderUnsafe`, `renderTreeUnsafe`) run outside Effect, return a `dispose`, and
accept only views that need no service. The others are Effects that require the view's services and
dispose it when their Scope closes; `renderToString` renders once and disposes at once.

## Server HTML in the browser

`renderToString` writes what the browser needs to adopt the page: each reactive range keeps its comment
markers (`<!--[-->…<!--]-->` for a region, `<!--for-->…<!--/for-->` for a list), and a static view stays plain
HTML. `hydrate` builds the same view against those nodes instead of creating new ones: it attaches handlers,
leaves equal attributes alone, and machine state then updates the adopted nodes.

```ts snippets/hosts.test.ts
const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    return h.button(
      { onClick: () => handle.send(counter.events.Increment) },
      "Clicked ",
      handle.select((state) => state.value),
    )
  }),
)

const app = document.createElement("div")
app.innerHTML = yield* renderToString(Counter()) // on the server
const button = app.querySelector("button")!
yield* hydrate(Counter(), app) // in the browser

button.click()
expect(app.querySelector("button")).toBe(button)
expect(button.textContent).toBe("Clicked 1")
```

`hydrate` has the type and Scope of `render`. When the HTML does not match the view (another tag, other text, a
missing node), it draws again only the nodes that differ: a new node takes the place of the server's, a missing
one is created, and server nodes the view does not have are removed. Every other server node is kept, and the
result is the DOM `render` would build. It logs one `[SIGIL_HYDRATION_MISMATCH]` warning, saying where the
HTML first differed and how many nodes were drawn again.
