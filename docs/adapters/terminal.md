# @sigil/terminal

A terminal renderer on top of the in-memory tree host. Views, machines, `For`, `useMachine` and
`@sigil/kit`'s `Dialog` and `Tabs` are reused unchanged; the package adds a vocabulary, a painter, a focus
model with the terminal's host effects, and a scoped `renderTerminal`. Code: [`packages/terminal/src`](../../packages/terminal/src), example:
[`examples/terminal`](../../examples/terminal/src/app.ts).

The tabs are an `effect-machine` actor spawned by sigil's own `useMachine(Tabs.machine, setup)` and read
through `Tabs.connect(handle, setup)`; the actor is stopped with the component's owner. The tab labels are
`t.text({ bind: api.trigger(panel) })` inside `t.box({ bind: api.list })`: the host focuses the selected tab,
and an arrow key reaches the list's `onKey`, which sends `Move`.

## Bindings and host effects

`terminalHost(root, onChange)` is the tree host with the terminal's `normalize` and host effects.
`normalize` keeps of a binding what a terminal uses: `id`, `hidden` (the painter skips the node), `onPress`,
`onKey`, a `focusable` mark (`"tab"`: a stop of the Tab sequence, from `tabStop: true` or `onPress`;
`"program"`: focused only by the component, from `tabStop: false`), and `role`, `label`, `selected`,
`expanded`, `state` as data. The host keeps which element has focus (the painter underlines it) and starts at
the first Tab stop. A key (from stdin, or `terminal.press(key)`) goes:

1. to the focused element's `onKey`, then its ancestors', until one returns `true`;
2. to the key listeners machines hold (`keys`: the dialog's Escape);
3. when no `onKey` used it, to the host: Tab and Shift+Tab move focus through the visible Tab stops (inside
   the innermost `trapFocus` element), Enter and Space call the focused element's `onPress`.

`focus`, `focused`, `shown`, `trapFocus` and `restoreFocus` work on that focus model; `outsidePress` and
`lockScroll` do nothing (no pointer, the frame does not scroll). The same `Dialog` and `Tabs` scenario runs
on this host and on the DOM in [`packages/kit/test/hosts.test.tsx`](../../packages/kit/test/hosts.test.tsx).

## Host mapping

`renderTerminal` mounts with `terminalHost`, `sigil/tree`'s `treeHost(onChange)` plus the terminal's
`normalize`, and paints the resulting tree; the port is "tree host + painter", like Ink's DOM-ish tree + Yoga +
string output.

| `Host` call                 | Tree host                                        | What the painter does with it                    |
| --------------------------- | ------------------------------------------------ | ------------------------------------------------ |
| `createElement(tag)`        | `{ kind: "element", tag, props: Map, children }` | `box` / `text` / `spacer`; unknown tags = column |
| `createText` / `setText`    | `{ kind: "text", text }`                         | a run inside `text`, or a bare line in a box     |
| `createMarker`              | `{ kind: "marker" }`                             | skipped                                          |
| `createFragment` + `insert` | `{ kind: "fragment" }`, flattened on insert      | the mount root is a fragment, painted as column  |
| `setProp(el, key, v)`       | `props.set` (`undefined`/`false` delete)         | style and layout props; `hidden` skips the node  |
| every mutation              | calls `onChange()`                               | schedules one repaint                            |

What the tree host needs: **explicit markers and fragments**. Regions and `For` rows are ranges between
two markers, so the tree must hold invisible nodes and walk siblings (`next`); a region builds into a
detached fragment before it has a parent. Both are ten lines in `tree/host.ts` and the painter only has
to filter `marker` out. The adapter uses the core as it is.

## Vocabulary: typed children without JSX

`t.box(props?, ...children)`, `t.text(style?, ...runs)`, `t.spacer()` call `element(tag, props, children)`
from `sigil/render`. Each builder types its own content model through `View<Tag>`:

```ts
t.box(
  { border: "round", title: "CPU" },
  t.text({ bold: true }, () => `${load()}%`),
) // ok
t.box("text") // error: a box holds views (View<"box" | "text" | "spacer">)
t.text(t.box()) // error: text holds strings, numbers, accessors and View<"text">
t.text({ blink: true }, "x") // error: unknown style
```

`For` and `component` keep the row/root tag, so `For({ each, children: (x) => t.text(x.title) })` is a
legal box child. Props are `Reactive<A>` (a value or an accessor); `bind` (on `box` and `text`) takes a part's
binding.

## Painter

`paint(root, width, { ansi? }) => string[]` is pure. Each node lays out into a block of lines of exactly
the width it was given (a line is a list of `{ text, style }` segments), so composition is padding and
concatenation:

- **column**: children stacked at the inner width, `gap` blank lines between.
- **row**: `text` and boxes with `width` take their natural width; other boxes and `spacer` share the
  free width (remainder to the first ones); blocks are padded to the tallest.
- **box**: `paddingX/Y`, then `border` (`single`, `round`, `double`, `bold`) with an optional `title`
  in the top edge and `borderColor`.
- **text**: nested runs inherit and override style; `\n` splits lines; overflow is clipped.
- Styles become SGR codes at the very end (`ansi: false` for tests).

`renderTerminal(view, { stdout, stdin?, width? })` is `Effect<Terminal, never, Scope | R>`:
`acquireRelease` enters the alternate screen, hides the cursor and sets raw mode; the finalizer restores
all three. `onChange` does `Queue.offerUnsafe` on a sliding queue of size 1, and one `forkScoped` fiber
takes from it and repaints, so any number of synchronous mutations cost one repaint per scheduler tick.
Repaints rewrite only lines that changed (`ESC[row;1H … ESC[K`), and `resize` forces a full one.
With `stdin`, every key goes to the host (`terminal.press`); `terminal.focused()` is the focused id.
`readKeys(stdin)` is a `Stream.callback` of `KeyPress` (`{ key, shift, ctrl }`, named like
`KeyboardEvent.key`) for the app's own keys; views
consume it with `yield* Effect.forkScoped(Stream.runForEach(keys, …))` in a component body, so the
subscription dies with the component. The program
quits by ending its own run of the stream (`Stream.takeUntil(q)`), which closes the scope.
`stdout`/`stdin` are small structural interfaces, so tests pass a recorder and a fake emitter.

## Comparison

|                 | @sigil/terminal                       | Ink 8                                | OpenTUI                       | effect/ui `OpenTuiHost`      |
| --------------- | ------------------------------------- | ------------------------------------ | ----------------------------- | ---------------------------- |
| Reconciliation  | none: fine-grained writes into a tree | React reconciler                     | renderables (imperative core) | VDOM per component           |
| Layout          | ~100-line row/column                  | Yoga (flexbox)                       | Yoga, native core             | OpenTUI's                    |
| Output          | full repaint of lines, line diff      | frame string per commit (log-update) | cell buffer diff              | OpenTUI frame per `commit()` |
| Batching        | sliding queue fiber per tick          | React commit + throttle              | its render loop               | `commit()` per flush         |
| Children typing | per tag (`View<"text">`)              | none (JSX)                           | none (JSX bindings)           | per category (`NoTextInput`) |
| Size            | ~530 lines incl. formatting           | large                                | native + bindings             | ~1.1k-line host              |

Ink and OpenTUI details are from [research/renderers-and-bindings.md](../research/renderers-and-bindings.md)
(npm and tarball reads), not re-verified here.

## Lessons

1. **The `Host` port held.** The DOM `Dialog` and `Tabs` machines and `connect` run unchanged: bindings
   name no platform, the terminal's `normalize` keeps what it uses, and the machines' focus and key work goes
   through the terminal's host effects.
2. **A host `commit()` hook** (called when the outermost flush of the signal engine ends) would replace the queue fiber
   and give exactly one paint per flush. `treeHost` calls `onChange` once per mutation, so the adapter
   must coalesce; that is fine but each host re-implements it.
3. Tree props are `Map<string, unknown>`, so the painter casts `border`/`color` back to their types. A
   vocabulary-typed tree (`TreeElement<Props>`) would remove those casts.
4. Without `@types/node` in `tsconfig.types`, `process` typing comes from Vite's types; the package itself
   only needs structural `TerminalOutput`/`TerminalInput`, which also keeps the Effect language service's
   `nodeBuiltinImport` rule quiet. Wide glyphs (CJK, emoji) count as one cell: no `string-width`.

## `--once` frame

`node examples/terminal/src/main.ts --once` (piped, so no ANSI; trailing spaces trimmed here):

```
╭─ sigil · terminal ───────────────────────────────────────────────────╮
│  Overview   CPU   Todos                             ←/→ tabs  q quit │
│ ┌─ Overview ───────────────────────────────────────────────────────┐ │
│ │ Views are host-independent: this is the in-memory tree host,     │ │
│ │ painted to ANSI lines. The tabs are @sigil/kit's machine.        │ │
│ │ uptime 0s                                                        │ │
│ └──────────────────────────────────────────────────────────────────┘ │
╰──────────────────────────────────────────────────────────────────────╯
```

Interactive run checked under `script` (a pty): `→` shows the CPU sparkline updating every 250 ms, `→`
again shows the `For` todo list, space toggles, `q` exits 0 and the output ends with `ESC[?25h ESC[?1049l`.
