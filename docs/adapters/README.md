# Renderers and adapters

sigil splits a UI into three parts that do not depend on each other:

| Part                                                                             | Lives in                                          | Knows about                                         |
| -------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------- |
| **Behaviour**: statecharts + `connect` prop bags                                 | `sigil/machine`, `@sigil/kit`                     | Effect only (and the DOM for focus/dismiss effects) |
| **State**: machines (the only writers); the signal engine, owners, Effect fibers | `sigil/machine`, `sigil/signal`                   | nothing about rendering                             |
| **Views**: host-independent `View`s                                              | `sigil/render` (+ the `h` builder in `sigil/dom`) | a `Host`, given at build time                       |

A renderer is either a **Host** for sigil's views, or a **binding** that lets another framework run sigil
machines and read sigil accessors.

```mermaid
flowchart LR
  kit["@sigil/kit<br/>Dialog, Tabs machines + connect"]
  sig["sigil/signal"]
  views["sigil/render<br/>View, For, Show, component"]
  subgraph hosts["Hosts for sigil views"]
    dom["sigil/dom<br/>domHost, h builder"]
    tree["sigil/tree<br/>treeHost, renderToString"]
    term["@sigil/terminal<br/>t builder, ANSI painter"]
    jsx["@sigil/jsx<br/>optional JSX syntax"]
  end
  subgraph bindings["Other frameworks"]
    react["@sigil/react<br/>useMachine, useSignal, normalizeProps"]
    eui["@sigil/effect-ui<br/>MachineBinding, Island"]
  end
  kit --> dom & term & react & eui
  sig --> views --> dom & tree
  tree --> term
  jsx --> views
  eui -- "Island: sigil view inside effect/ui" --> dom
```

## The matrix

|                           | sigil DOM (`h`)                                                      | sigil DOM (JSX)               | tree / string                 | terminal                                       | React                                 | effect/ui                                                  |
| ------------------------- | -------------------------------------------------------------------- | ----------------------------- | ----------------------------- | ---------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| Package                   | `sigil/dom`                                                          | `@sigil/jsx`                  | `sigil/tree`                  | `@sigil/terminal`                              | `@sigil/react`                        | `@sigil/effect-ui`                                         |
| Kind                      | host                                                                 | syntax over the DOM host      | host                          | host on the tree host                          | binding                               | binding + island                                           |
| Update granularity        | one node / attribute                                                 | same                          | same                          | one repaint per tick, changed lines only       | component re-render                   | component view + VDOM diff                                 |
| Children typed by element | **yes** (content model)                                              | no (`JSX.Element`)            | yes (same views)              | **yes** (`box` takes views, `text` takes text) | no                                    | effect/ui builder rules                                    |
| Kit machines              | `bind={api.trigger}`                                                 | `bind`                        | n/a (no events)               | `bind`, keys mapped to events                  | `{...normalizeProps(api.trigger())}`  | Model mirrors the machine; handlers replayed into messages |
| Effects / services        | owner tree, one Layer                                                | same                          | same                          | scoped Effect                                  | `SigilProvider`                       | component Layer                                            |
| Example                   | [todos](../../examples/todos), [dashboard](../../examples/dashboard) | [notes](../../examples/notes) | `builder.test.ts`             | [terminal](../../examples/terminal)            | [react-kit](../../examples/react-kit) | [effect-ui-kit](../../examples/effect-ui-kit)              |
| Write-up                  | [design.md](../design.md)                                            | [design.md](../design.md)     | [findings.md](../findings.md) | [terminal.md](terminal.md)                     | [react.md](react.md)                  | [effect-ui.md](effect-ui.md)                               |

Bundle sizes (all JS chunks, gzip, from `pnpm build`, 2026-12-13): dashboard 74.8 kB, todos 77.8 kB, notes
85.1 kB, effect-ui-kit 107.2 kB (effect/ui + sigil), react-kit 123.4 kB (React + sigil + kit). Every sigil app
carries Effect, Schema and effect-machine, since its state is machines ([performance.md](../performance.md)).

## The Host port

[render/view.ts](../../packages/sigil/src/render/view.ts). Eleven operations:

```ts
interface Host {
  createElement(tag): HostNode
  createText(text): HostNode
  isText(node)
  setText(node, text)
  createMarker(label): HostNode // invisible range edge (a comment in the DOM)
  createFragment(): HostNode // detached parent, so a range can update before it is attached
  parent(node)
  next(node)
  insert(parent, node, before)
  remove(node)
  setProp(element, key, value) // on* keys are handlers, undefined removes
}
```

Views do not capture a host. `mount(host, view, container)` sets the active host while building; every
region and `For` captures it for its later updates. That is why one `App()` renders to the DOM, a string and a
terminal without changes.

## The same machine everywhere

`Tabs.machine` and `Tabs.connect` from `@sigil/kit` are used unchanged by the DOM examples, the React example,
the effect/ui example and the terminal example. The machines are `effect-machine` machines; `connect` takes a
`Handle` ([machine.ts](../../packages/sigil/src/machine/machine.ts)): `state()`, `send`, `matches`, `actor`,
`elements`. Each adapter spawns the actor with `Kit.setup(...)` and only decides how `state()` becomes
reactive:

| Renderer  | `state()` is                                                                        |
| --------- | ----------------------------------------------------------------------------------- |
| sigil     | the signal engine, read with `select` / `project` (`useMachine` in `sigil/machine`) |
| React     | a `useSyncExternalStore` snapshot                                                   |
| effect/ui | the component Model, updated by a Subscription                                      |
| terminal  | the same as sigil (the terminal is a sigil host)                                    |

## What the adapters taught us

- **Renderers commit at different times.** The dialog focused its content one tick after opening. That was
  enough for sigil's DOM host (synchronous) and for happy-dom, but not for effect/ui in Chrome, which renders
  on its next pass. The kit now waits for the content to be visible (`whenVisible`, at most 10 frames) before
  focusing. A `commit()` hook on `Host` would make this explicit for sigil's own hosts.
- **Callback prop bags vs message-based frameworks.** zag-style bags carry callbacks; effect/ui wants handlers
  that return messages. The effect/ui binding replays the callback against a recording `send`. It works because
  the kit calls `preventDefault` exactly when it sends. Event descriptors next to callbacks would remove the trick.
- **Prop naming is per framework.** DOM bags (`tabindex`, `class`) need `normalizeProps` for React (`tabIndex`,
  `className`), as in zag.
- **Schema duplication** (fixed by moving to effect-machine). effect/ui needs Schemas for Model, messages and
  command args, so machine state and event types used to be written twice. effect-machine states and events
  are Schemas, and the kit exports them.
- **Event types must be renderer-neutral.** `Tabs` `onKeyDown` now takes `{ key, preventDefault }`, which a DOM
  event, a React synthetic event and a terminal key all satisfy.
- **StrictMode double mounts** start an actor twice in dev; the React binding stops it on cleanup and spawns
  again, and takes DOM ids from `useId()` so they survive the restart.

## Suggested core changes (collected from the adapters, not made yet)

1. `Host.commit?()` called once per flush of the signal engine (terminal batching, effect/ui-like hosts).
2. Kit `connect` returns event descriptors next to callbacks (the kit now exports Schemas for states and
   events, via effect-machine).
3. `Elements.get` abstracted, so focus/dismiss effects can target non-DOM hosts.
4. Export the element-id format (`makeElements` is exported; the `${base}:${part}` shape is not documented as stable).
