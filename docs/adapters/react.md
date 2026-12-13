# `@sigil/react`: sigil machines inside React

`@sigil/react` ([source](../../packages/react/src/index.ts), ~185 lines) runs sigil's machines (the kit's, or
an app's `valueMachine`s) as `effect-machine` actors in React components, and lets React read
a sigil accessor. The [example](../../examples/react-kit/src/App.tsx) uses the same `Dialog` and `Tabs` machines
as the sigil DOM examples, unchanged, and keeps its click count in a `valueMachine`.

## How it works

| Export                          | Mechanism                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SigilProvider`                 | React context holding a `Context.Context` of Effect services; machine work runs with it (default `Context.empty()`).                                                                                                                                                                                                                                     |
| `useMachine(machine, options)`  | `Machine.spawn` + `actor.start` once per mount (lazily in a ref) with the provider's services, `options.provide`, the actor's `Elements` and the browser's `HostEffects` (`domEffects`, unless the provider's services hold another host's); state through `useSyncExternalStore(actor.client.subscribe, actor.client.getSnapshot)`; returns a `Handle`. |
| `useSignal(accessor)`           | Reads a sigil accessor that lives outside React (a sigil `MachineHandle`'s `select`, a `computed`) with `useSyncExternalStore`: `subscribe` opens an `owner` with a `watch` that keeps the latest value and calls `notify`.                                                                                                                              |
| `normalizeProps(binding)`       | A binding as React DOM props: `aria-*`, `data-component`/`data-part`/`data-state`, `tabIndex`, `onClick` for `onPress` (with `type="button"`), `onKeyDown` for `onKey` (its `true` cancels the default).                                                                                                                                                 |
| `normalizeNativeProps(binding)` | A binding as React Native props: `role`, `aria-*` (`aria-expanded`, `aria-selected`, `aria-modal`, …), `id`, `testID` (the part), `focusable`, `onPress`, and `display: "none"` when hidden. react-native-web renders them as the web's attributes.                                                                                                      |

`useMachine` takes the same options as sigil's (`{ input, provide, id, name }`), so a kit's `setup(...)` result
is passed as is. The `Handle` it returns is the renderer-neutral seam: `state()`, `send` (one sender per event,
`makeSenders(machine.eventSchema, actor.client.send)`), `matches`, `actor` (the effect-machine `ActorRef`) and
`elements`. React's handle has no `select` or `project`: the component
re-renders on every transition. sigil's own `useMachine` backs `state` with the signal engine; React backs it
with the snapshot. `Dialog.connect` and `Tabs.connect` do not know which.

```tsx
/** @jsxImportSource react */
const DeleteDialog = (props: { readonly open?: boolean }) => {
  const [setup] = useState(() => Dialog.setup({ autoCloseMs: 10_000 }))
  const handle = useMachine(Dialog.machine, setup)
  const dialog = Dialog.connect(handle, setup)
  useEffect(() => {
    if (props.open !== undefined) dialog.setOpen(props.open)
  }, [props.open, handle.send])
  const clicks = useMachine(clicksMachine) // a valueMachine: state is { _tag: "Idle", value }
  return (
    <>
      <button
        {...normalizeProps(dialog.trigger())}
        onPointerDown={() => clicks.send.Click()}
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

Escape, outside click, the focus trap, focus return, the scroll lock and the auto-close timer are all work owned by
the `Open` state, done through the host effects (`.spawn`: document listeners and fibers released when the actor
leaves `Open`). React only renders the bindings.

The same components drawn with React Native's `View`, `Pressable` and `Text` take
`{...normalizeNativeProps(dialog.trigger())}` ([test](../../packages/react/test/native.test.tsx), with
react-native-web): `role="button"`, `aria-expanded`, `onPress`; the dialog moves focus in and returns it on
Escape through the same browser host effects.

## React vs sigil's DOM renderer

- **Re-render granularity.** sigil patches exactly the attributes whose accessor changed (`bind={api.trigger}`
  is a watcher per binding). In React any machine transition re-renders the whole component that called
  `useMachine`, and every binding is rebuilt; React's diff then finds the two attributes that changed.
  Bindings are called (`api.trigger()`), not passed as accessors. Split components to scope re-renders.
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
  re-render. Stopping finishes asynchronously, so the old actor's `Open` cleanup can run after the new actor
  opened. The kit reports `onOpenChange` from state changes in an actor-lifetime `.background`, which a stop
  interrupts silently, so StrictMode reports nothing extra.
  Ids come from `useId()` through `makeElements`, so the new actor keeps the same DOM ids (and SSR ids
  would match).
- **Controlled props.** `input` is read once, only, when the actor is spawned. A
  controlled prop is an event: call `dialog.setOpen(open)` from a `useEffect` keyed on `open` (and
  `handle.send`, which changes when StrictMode spawns a new actor). Options a machine reads while it runs come from the
  kit's options service (`setup(() => input)` reads the latest), so keep the `setup` result stable
  (`useState`) or pass an accessor.
- **Prop naming.** The kit emits bindings, no platform names; `normalizeProps` writes React's (`tabIndex`,
  `aria-*`, `onClick`). Typing: `NormalizedProps<T>` is `HTMLAttributes<T>` plus `type`, so the result spreads
  on any element (`AllHTMLAttributes` failed on `<button>` because its `type` is a string).
- **Keys.** A binding's `onKey` takes a `KeyPress`; `normalizeProps` builds it from the synthetic event's
  `nativeEvent` and cancels the default when `onKey` returns `true`.
- **Focus timing.** The `Open` work waits until `content` is shown (`shown`: attached, not `hidden`, not
  `display: none`, at most 10 frames), then focuses inside it, so it does not depend on when React commits.
  Escape comes from a document listener (not a React event); the exit gives focus back to what had it, or to
  the trigger, which is always visible.

## JSX pragma

The repo sets `jsxImportSource: "@sigil/jsx"` globally. Every React file starts with
`/** @jsxImportSource react */`. That pragma works for tsc, for Vite/oxc (the example's `vite.config.ts`
also sets `importSource: "react"`), and for vitest even though its config says `@sigil/jsx`: the per-file
pragma wins in all three (the tests render real React elements; the bundle contains
`react.transitional.element`).

## Lessons

1. The `Handle` interface is enough: a renderer only has to make `state()` current at the time `connect`
   runs.
2. Spawning an actor runs its initial state's work immediately, which clashes with React's "render is
   pure" rule. The ref trick works in React 19 (the StrictMode double render reuses refs); a pure
   "create" step (ids, initial state) separate from `actor.start` would let the adapter run work only in a
   layout effect, with no dev double-start.
3. `connect` returning accessors fits sigil; for React a plain object would be simpler. Calling `api.x()`
   in render is the small tax for sharing one `connect`.
4. Bindings name no platform, so React DOM and React Native are two `normalize` functions over the same
   `connect`.
