# `@sigil/react`: sigil machines inside React

`@sigil/react` ([source](../../packages/react/src/index.ts), ~185 lines) runs sigil's machines (the kit's, or
an app's `valueMachine` and `taskMachine`) as `effect-machine` actors in React components, and lets React read
a sigil accessor. The [example](../../examples/react-kit/src/App.tsx) uses the same `Dialog` and `Tabs` machines
as the sigil DOM examples, unchanged, and keeps its click count in a `valueMachine`.

## How it works

| Export                         | Mechanism                                                                                                                                                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SigilProvider`                | React context holding a `Context.Context` of Effect services; machine work runs with it (default `Context.empty()`).                                                                                                                                     |
| `useMachine(machine, options)` | `Machine.spawn` + `actor.start` once per mount (lazily in a ref) with the provider's services, `options.provide` and the actor's `Elements`; state through `useSyncExternalStore(actor.client.subscribe, actor.client.getSnapshot)`; returns a `Handle`. |
| `useSignal(accessor)`          | Reads a sigil accessor that lives outside React (a sigil `MachineHandle`'s `select`, a `computed`) with `useSyncExternalStore`: `subscribe` opens an `owner` with a `watch` that keeps the latest value and calls `notify`.                              |
| `normalizeProps(bag)`          | Renames `tabindex`/`class`/`for`/`readonly` to React's names and drops `undefined`.                                                                                                                                                                      |

`useMachine` takes the same options as sigil's (`{ input, provide, id, name }`), so a kit's `setup(...)` result
is passed as is. The `Handle` it returns is the renderer-neutral seam: `state()`, `send`, `matches`, `actor`
(the effect-machine `ActorRef`) and `elements`. React's handle has no `select` or `project`: the component
re-renders on every transition. sigil's own `useMachine` backs `state` with the signal engine; React backs it
with the snapshot. `Dialog.connect` and `Tabs.connect` do not know which.

```tsx
/** @jsxImportSource react */
const DeleteDialog = (props: { readonly open?: boolean }) => {
  const [setup] = useState(() => Dialog.setup({ autoCloseMs: 10_000 }))
  const handle = useMachine(Dialog.machine, setup)
  const { send } = handle
  useEffect(() => {
    if (props.open !== undefined) send(Dialog.follow(props.open))
  }, [props.open, send])
  const dialog = Dialog.connect(handle, setup)
  const clicks = useMachine(clicksMachine) // a valueMachine: state is { _tag: "Value", value }
  return (
    <>
      <button
        {...normalizeProps(dialog.trigger())}
        onPointerDown={() => clicks.send(ClicksEvent.Click)}
      >
        Delete ({clicks.state().value})
      </button>
      <div {...normalizeProps(dialog.content())}>
        <h2 {...normalizeProps(dialog.title())}>Delete account?</h2>
        <button {...normalizeProps(dialog.closeTrigger())}>Cancel</button>
      </div>
    </>
  )
}
```

`useSignal` is for state that sigil code outside React owns: `useSignal(handle.select((s) => s.value))` on a
handle from sigil's `useMachine`. Pass a stable accessor; a new one subscribes again.

Escape, outside click, the focus trap, focus return and the auto-close timer are all work owned by the
`Open` state (`.spawn`: document listeners and fibers interrupted when the actor leaves `Open`). React only renders the bags.

## React vs sigil's DOM renderer

- **Re-render granularity.** sigil patches exactly the attributes whose accessor changed (`bind={api.trigger}`
  is a watcher per bag). In React any machine transition re-renders the whole component that called
  `useMachine`, and every `connect` bag is rebuilt; React's diff then finds the two attributes that changed.
  Bags are called (`api.trigger()`), not passed as accessors. Split components to scope re-renders.
- **Tearing.** uSES gives a consistent snapshot per render, so concurrent rendering cannot show two
  values of the same state. The cost: updates from these stores are always synchronous (no transitions,
  no time-slicing). sigil itself is synchronous and glitch-free, so nothing is lost relative to it.
- **Snapshot identity.** `getSnapshot` must return the same reference while nothing changed. `useSignal`
  caches the value the watcher last saw instead of calling the accessor, so an accessor returning a fresh
  object per call does not loop. Actor state is already stable: `actor.client.getSnapshot()` only changes when a transition writes a new
  state. `client.subscribe` does not deliver the current state, which uSES does not need.
- **StrictMode.** Dev mode mounts, unmounts and remounts effects. `useMachine` spawns the actor in render
  (the handle must exist for the first render: ids, state), stops it with `actor.client.stop()` in the
  layout-effect cleanup and, when the effect re-runs on a stopped actor, spawns a new one and forces a
  re-render. Stopping finishes asynchronously, which first made a `defaultOpen` dialog call
  `onOpenChange(true, true, false)` in dev: the old actor's `Open` cleanup ran after the new actor opened, so
  the parent believed the open dialog was closed. The kit now reports `onOpenChange` from state changes in an
  actor-lifetime `.background`, which a stop interrupts silently; StrictMode reports nothing extra.
  Ids come from `useId()` through `makeElements`, so the new actor keeps the same DOM ids (and SSR ids
  would match).
- **Controlled props.** `input` is read once, only, when the actor is spawned. A
  controlled prop is an event: send `Dialog.follow(open)` from a `useEffect` keyed on `open` (and `send`,
  which changes when StrictMode spawns a new actor). Options a machine reads while it runs come from the
  kit's options service (`setup(() => input)` reads the latest), so keep the `setup` result stable
  (`useState`) or pass an accessor.
- **Prop naming.** The kit emits DOM attribute names (`tabindex`, `aria-*`, `hidden`, `onClick`). React
  needs `tabIndex`/`className`/`htmlFor`/`readOnly`; `aria-*`, `data-*`, `hidden`, `role`, `id` pass
  through. Typing: `NormalizedProps<T>` is `HTMLAttributes<T>` plus `type`/`htmlFor`/`readOnly`, so the
  result spreads on any element (`AllHTMLAttributes` failed on `<button>` because its `type` is a string).
- **Event objects.** `Tabs.connect`'s `onKeyDown` is typed with the DOM `KeyboardEvent`; React passes a
  synthetic event. It works because the handler only reads `key` and calls `preventDefault`, but the type
  is a lie at the boundary (hidden by `normalizeProps` taking `object`).
- **Focus timing.** The `Open` work waits until `content` is visible, then focuses inside it. That works in React because a
  click is a discrete event: `actor.client.send` processes the event synchronously and the uSES update commits before the fiber resumes, so `content`
  is no longer `hidden`. Escape comes from a document listener (not a React event); the exit only focuses
  the trigger, which is always visible, so it does not depend on React's commit timing.

## JSX pragma

The repo sets `jsxImportSource: "@sigil/jsx"` globally. Every React file starts with
`/** @jsxImportSource react */`. That pragma works for tsc, for Vite/oxc (the example's `vite.config.ts`
also sets `importSource: "react"`), and for vitest even though its config says `@sigil/jsx`: the per-file
pragma wins in all three (the tests render real React elements; the bundle contains
`react.transitional.element`).

## Lessons

1. The `Handle` interface was enough: no kit change was needed. A renderer only has to make `state()`
   current at the time `connect` runs.
2. Spawning an actor runs its initial state's work immediately, which clashes with React's "render is
   pure" rule. The ref trick works in React 19 (the StrictMode double render reuses refs); a pure
   "create" step (ids, initial state) separate from `actor.start` would let the adapter run work only in a
   layout effect, with no dev double-start.
3. `connect` returning accessors fits sigil; for React a plain object would be simpler. Calling `api.x()`
   in render is the small tax for sharing one `connect`.
4. A typed event in a bag (`KeyboardEvent`) leaks the DOM into the renderer-neutral layer. A kit-level
   event shape (`{ key, preventDefault }`) would type-check for every renderer.
