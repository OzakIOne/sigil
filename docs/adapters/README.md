# Renderers and adapters

sigil splits a UI into three parts that do not depend on each other:

| Part                                                                             | Lives in                                          | Knows about                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------ |
| **Behaviour**: statecharts + `connect` bindings                                  | `sigil/machine`, `@sigil/kit`                     | Effect, and the host's `HostEffects` (a service) |
| **State**: machines (the only writers); the signal engine, owners, Effect fibers | `sigil/machine`, `sigil/signal`                   | nothing about rendering                          |
| **Views**: host-independent `View`s                                              | `sigil/render` (+ the `h` builder in `sigil/dom`) | a `Host`, given at build time                    |

What a host or an adapter builds on (`view`, `element`, `mount`, `makeRuntime`, the owner tree, `makeSenders`,
`makeElements`, `domHost`, `treeHost`) is in `sigil/host`; apps do not import it.

A renderer is either a **Host** for sigil's views, or an **adapter** that lets another framework run sigil
machines and read sigil accessors. Either way it brings two things for the kit: a `normalize` that turns a
part's **binding** (renderer-neutral: `role`, `expanded`, `selected`, `controls`, `hidden`, `tabStop`,
`onPress`, `onKey`) into its own props, and the **host effects** its machines run with (focus, focus trap and
restore, keys, a press outside, scroll lock). So one `Dialog.machine` and one `Dialog.connect` run unchanged on
all of them.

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
    react["@sigil/react<br/>useMachine, useSignal, normalizeProps, normalizeNativeProps"]
    eui["@sigil/effect-ui<br/>Machine, Island"]
  end
  kit --> dom & term & react & eui
  sig --> views --> dom & tree
  tree --> term
  jsx --> views
  eui -- "Island: sigil view inside effect/ui" --> dom
```

## The matrix

|                           | sigil DOM (`h`)                                                      | sigil DOM (JSX)               | tree / string                 | terminal                                       | React                                                                      | effect/ui                                                         |
| ------------------------- | -------------------------------------------------------------------- | ----------------------------- | ----------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Package                   | `sigil/dom`                                                          | `@sigil/jsx`                  | `sigil/tree`                  | `@sigil/terminal`                              | `@sigil/react`                                                             | `@sigil/effect-ui`                                                |
| Kind                      | host                                                                 | syntax over the DOM host      | host                          | host on the tree host                          | adapter                                                                    | adapter + island                                                  |
| Update granularity        | one node / attribute                                                 | same                          | same                          | one repaint per tick, changed lines only       | component re-render                                                        | component view + VDOM diff                                        |
| Children typed by element | **yes** (content model)                                              | no (`JSX.Element`)            | yes (same views)              | **yes** (`box` takes views, `text` takes text) | no                                                                         | effect/ui builder rules                                           |
| Kit bindings (normalize)  | `bind={api.trigger}`: `aria-*`, `onClick`, `onKeyDown`               | `bind`                        | `bind`: the web's attributes  | `bind`: `onPress`, `onKey`, a focus mark       | `{...normalizeProps(api.trigger())}`; React Native: `normalizeNativeProps` | `spread(builder, api.trigger())`: handlers replayed into messages |
| Host effects              | `domEffects` (provided by `render`, `hydrate`)                       | same                          | none (`inertEffects`)         | the terminal's: focus model, key listeners     | `domEffects`, or the provider's                                            | `domEffects`                                                      |
| Effects / services        | owner tree, one Layer                                                | same                          | same                          | scoped Effect                                  | `SigilProvider`                                                            | component Layer                                                   |
| Example                   | [todos](../../examples/todos), [dashboard](../../examples/dashboard) | [notes](../../examples/notes) | `builder.test.ts`             | [terminal](../../examples/terminal)            | [react-kit](../../examples/react-kit)                                      | [effect-ui-kit](../../examples/effect-ui-kit)                     |
| Write-up                  | [design.md](../design.md)                                            | [design.md](../design.md)     | [hosts](../guide/04-hosts.md) | [terminal.md](terminal.md)                     | [react.md](react.md)                                                       | [effect-ui.md](effect-ui.md)                                      |

Bundle sizes (all JS chunks, gzip, from `pnpm build`, 2026-12-13): dashboard 74.8 kB, todos 77.8 kB, notes
85.1 kB, effect-ui-kit 107.2 kB (effect/ui + sigil), react-kit 123.4 kB (React + sigil + kit). Every sigil app
carries Effect and Schema, since its state is machines ([performance.md](../performance.md)).

## The Host port

[render/view.ts](../../packages/sigil/src/render/view.ts). Eleven operations, and `normalize`:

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
  normalize(binding): Props // what `bind` sets: a part's binding as this host's props
}
```

A host's `HostEffects` are not part of the port (the DOM ones need Effect, which `renderUnsafe` leaves out of
the bundle): the scoped renderer provides them to the components it builds (`render` provides `domEffects`,
`renderTerminal` the terminal's), and `useMachine` gives them to the actor; without a renderer it gets
`inertEffects`.

Views do not capture a host. `mount(host, view, container)` sets the active host while building; every
region and `For` captures it for its later updates. That is why one `App()` renders to the DOM, a string and a
terminal without changes.

## The same machine everywhere

`Tabs.machine` and `Tabs.connect` from `@sigil/kit` are used unchanged by the DOM examples, the React example,
the effect/ui example and the terminal example. Every adapter runs them in sigil's one actor (`Actor.make`); `connect` takes a
`Handle` ([machine.ts](../../packages/sigil/src/machine/machine.ts)): `state()`, `send` (one sender per event,
built with `makeSenders`), `matches`, `elements`. Each adapter starts the actor with `Kit.setup(...)` and only decides how `state()` becomes
reactive:

| Renderer  | `state()` is                                                                        |
| --------- | ----------------------------------------------------------------------------------- |
| sigil     | the signal engine, read with `select` / `project` (`useMachine` in `sigil/machine`) |
| React     | a `useSyncExternalStore` snapshot                                                   |
| effect/ui | the component Model, updated by a Subscription                                      |
| terminal  | the same as sigil (the terminal is a sigil host)                                    |

## What the adapters taught us

- **Renderers commit at different times.** sigil's DOM host and happy-dom commit synchronously; effect/ui in
  Chrome renders on its next pass, React on its next commit. So the browser's host effects wait until the
  dialog's content is shown (`shown`, at most 10 frames) before focusing it. A `commit()` hook on `Host` would
  make this explicit for sigil's own hosts.
- **Callback bindings vs message-based frameworks.** A binding carries callbacks (`onPress`, `onKey`); effect/ui
  wants handlers that return messages. The effect/ui adapter replays the callback against a recording `send`.
- **Prop names are per host.** A binding names no platform; `normalize` writes `aria-expanded` and `tabindex`
  on the web, `tabIndex` in React, `role` and `aria-*` in React Native, `onKey` in the terminal.
- **One Schema per state and event.** effect/ui needs Schemas for Model, messages and command args.
  machine states and events are Schemas, and the kit exports them, so they are written once.
- **Keys are renderer-neutral.** `onKey` takes a `KeyPress` (`{ key, shift, ctrl }`, named like
  `KeyboardEvent.key`) and returns `true` when it used it; the web cancels the browser's default then, the
  terminal skips its own (moving focus, pressing).
- **StrictMode double mounts** start an actor twice in dev; the React adapter stops it on cleanup and spawns
  again, and takes ids from `useId()` so they survive the restart.

## Suggested core changes (collected from the adapters, not made yet)

1. `Host.commit?()` called once per flush of the signal engine (terminal batching, effect/ui-like hosts).
2. Kit `connect` returns event descriptors next to callbacks (the kit exports Schemas for states and events).
3. Export the element-id format (`makeElements` is exported; the `${base}:${part}` shape is not documented as stable).
