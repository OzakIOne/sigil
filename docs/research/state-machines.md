# State-machine-first components for sigil

Research date: 2026-12-10. Sources were read from shallow clones (nothing executed):

| Source | Revision read | Path |
| --- | --- | --- |
| zag-js (`chakra-ui/zag`) | `@zag-js/core` 1.49.1 | `/tmp/claude-1000/research/zag` |
| XState (`statelyai/xstate`, `main`) | core `6.0.0-beta.12`, `@xstate/store` 5.0.0-alpha.8, `@xstate/effect` 1.0.0-beta.5 | `/tmp/claude-1000/research/xstate` |
| `@typeonce/effect-machine` (287★, pushed 2026-11-28) | 0.48.0, Effect `^4` | `/tmp/claude-1000/research/em-typeonce` |
| `effect-machine` by cevr (87★, pushed 2026-12-01) | 0.32.2, Effect `>=4 <5` | `/tmp/claude-1000/research/em-cevr` |
| Effect UI | `packages/ui/src/Component.ts`, `packages/ui-kit/src/Dialog.ts` | `/tmp/claude-1000/eui/repo` |

Web search was unavailable in this session (search API key rejected). Repos were found through the npm registry
and GitHub search APIs instead. Ark UI and XState v5 details come from prior knowledge of their public APIs, not from
a fresh read; bundle sizes are approximate.


> **Update (2026-12-10).** sigil now uses `effect-machine` (cevr) instead of its own interpreter, at the
> user's request. The zag-style split described below remains: machines are effect-machine machines, and
> `sigil/machine` provides `useMachine`, `Handle`, `Elements` and `anatomy`. See
> [design.md §3](../design.md#3-machines-zags-split-effect-machines-lifetimes) and
> [findings.md](../findings.md).

## TL;DR

- zag's real value is the **split**, not the interpreter: `machine` (data) → adapter-run `service` → `connect(service, normalize)` → prop bags per anatomy part. The interpreter in zag is ~300 lines **re-implemented in every framework adapter** on top of that framework's reactivity.
- zag is a deliberately small statechart subset: nested states (dotted paths), guards, entry/exit actions, **effects that return a cleanup** (scoped to the state), `watch`, controlled/uncontrolled context via `bindable`. No parallel states, no history, no `after`, no actors. Delays are effects that set and clear timeouts.
- XState is the full statechart (parallel, history, delays, actors, inspection, Stately editor). Too heavy and too foreign for a component layer, and its main branch is moving to v6 beta.
- `@typeonce/effect-machine` is the serious Effect-native one: Schema-typed states/events, hierarchy, parallel, history, timers, invocations of Effect/Stream **owned by their state and interrupted on exit**, devtools, oxlint plugin, and an explicit goal of becoming an Effect core module. It is pre-1.0 with an ~8.8k-line `Machine.ts` and a heavy, verbose type-level API. cevr's `effect-machine` is simpler (flat states, `.on`/`.when`/`.task`/`.spawn`) and actor-oriented.
- Effect UI's TEA (`model / message / update`) is a reducer, not a statechart: no finite state value, guards are inline `if`s, effects are not scoped to a state, and impossible combinations stay representable (its `DialogModel` has `mounted`, `started`, `openMethod`, `closeMethod`… as independent fields).
- **Recommendation:** sigil ships its own tiny Effect-native statechart core with zag's `machine / connect` split. Do not depend on XState. Watch `@typeonce/effect-machine`; keep sigil's machine format close enough to it that machines can be migrated if it lands in Effect core.

## 1. zag-js in detail

### 1.1 Core (`packages/core`)

`createMachine(config)` just validates and returns the config (`create-machine.ts`, 41 lines). The machine is
**data plus named implementations**. The type parameter is a schema of string unions:

```ts
interface MachineSchema {
  props?: {...}; context?: {...}; refs?: {...}; computed?: {...}
  state?: string; tag?: string; guard?: string; action?: string; effect?: string
  event?: { type: string } & Dict
}
```

`Machine<T>` fields (from `types.ts`):

| Field | Role |
| --- | --- |
| `props({ props, scope })` | Normalize user props and fill defaults (e.g. dialog: `modal` → `trapFocus`, `preventScroll`). |
| `initialState({ prop })` | Initial state value, may depend on props (`open ? "open" : "closed"`). |
| `context({ bindable, prop, scope, … })` | Record of `Bindable<T>`: values that can be **controlled or uncontrolled** (`value: prop("x")`, `defaultValue`, `onChange`). This is how `value`/`onValueChange` work everywhere. |
| `computed` | Derived values, recomputed on read. |
| `refs()` | Non-reactive mutable slots (e.g. `returnFocusEl`). |
| `watch({ track, action, prop })` | React to prop/context changes: `track([() => prop("open")], () => action(["toggleVisibility"]))`. |
| `states` | Nested by `states` + `initial`; state values are dotted strings (`"open.idle"`), typed by template-literal types for sibling/child targets. |
| `on` per state or root | `Transition = { target?, actions?, guard?, reenter? }` or an array: the first passing guard wins. |
| `entry` / `exit` | Arrays of action names (sync). |
| `effects` | Arrays of effect names; each implementation **returns a cleanup**, run when that state exits. |
| `tags` | `state.hasTag("overlay")`. |
| `implementations.{guards, actions, effects}` | Named functions receiving `Params<T>` (`state, context, prop, refs, computed, scope, send, event, guard, choose, track, flush`). |

`setup<T>()` adds `guards.and/or/not` and `choose`. Events support `replaces: key` (a newer event with the same key
drops a queued one). `Scope` wraps ids and root node: `getById`, `getActiveElement`, `getDoc`, `getWin`. That is
shadow-DOM and iframe safety for every DOM query.

### 1.2 The adapter boundary: the `Service`

The adapter's `useMachine(machine, props)` returns a `Service<T>`:

```ts
type Service<T> = {
  state: Bindable<T["state"]> & { matches(...s): boolean; hasTag(t): boolean }
  context: { get(k); set(k, v); initial(k); hash(k) }
  send(event): void
  prop(k): T["props"][k]
  scope: Scope
  computed(k); refs: { get(k); set(k, v) }
  event: Event & { current(); previous() }
  getStatus(): MachineStatus
}
```

`connect(service, normalize)` only reads from this surface. The important fact, visible in
`frameworks/solid/src/machine.ts` (326 lines): **the interpreter lives in the adapter**, not in core. Core exports
helpers (`findTransition`, `getExitEnterStates`, `resolveStateValue`, `matchesState`, `hasTag`). Each adapter builds:

1. `scope` and `props` as framework memos; `prop(k)` reads the memo, so connect re-runs reactively.
2. `context` from `machine.context({ bindable: createBindable })`; Solid's `createBindable` is a `createSignal` plus
   a `controlled` memo. When `props().value !== undefined` it reads the prop and calls `onChange` instead of writing.
3. `state` is itself a bindable. Its `onChange(next, prev)` does the whole transition: compute
   exiting/entering paths, run exit effect cleanups (stored in `Map<path, cleanup>`), exit actions, transition
   actions, start entering effects, then entry actions.
4. `send` queues a microtask, finds the transition from the current state upward, runs `choose` (guards), then sets
   `state` (triggering 3), re-invokes on `reenter`, or runs actions only for self-transitions.
5. Lifecycle comes from the host: `onMount` invokes the initial state, and `onCleanup` runs all cleanups and root `exit`.

`normalizeProps` (`createNormalizer` from `@zag-js/types`) maps the React-flavored prop bag that `connect` emits to
the renderer: Solid renames `onChange → onInput`, `onFocus → onFocusIn`, `className → class`, `htmlFor → for`,
hyphenates style keys, and turns string `children` into `textContent`. Connect calls `normalize.button({...})`,
`normalize.element({...})`, `normalize.input(...)`, so the bag is typed per element through `PropTypes`.

### 1.3 A concrete component: dialog

Files: `dialog.anatomy.ts` (13 lines), `dialog.machine.ts` (271), `dialog.connect.ts` (124), `dialog.dom.ts` (51),
`dialog.types.ts` (202), `dialog.props.ts` (34).

- **anatomy**: `createAnatomy("dialog").parts("trigger","backdrop","positioner","content","title","description","closeTrigger")`
  gives `parts.trigger.attrs = { "data-scope": "dialog", "data-part": "trigger" }`, used for styling and DOM lookup.
- **machine**: two states, `open` and `closed`. `open.entry = ["setReturnFocusEl","setInitialFocus"]`,
  `open.effects = ["trackRenderedElements","trackDismissableElement","trapFocus","preventScroll","hideContentBelow"]`.
  Every DOM concern (dismissable layers, focus trap, scroll lock, `aria-hidden` siblings) is an **effect scoped to
  `open`** whose cleanup runs on exit. Controlled mode uses guarded arrays:
  `CLOSE: [{ guard: "isOpenControlled", actions: ["invokeOnClose"] }, { target: "closed", actions: [...] }]` plus
  `watch` on `prop("open")` that sends `CONTROLLED.OPEN/CLOSE`.
- **dom**: id builders and getters bound to `scope` (`getContentId(scope)`, `getTriggerEl(scope)`).
- **connect**: returns `{ open, setOpen, getTriggerProps(), getBackdropProps(), getPositionerProps(), getContentProps(), getTitleProps(), … }`.
  Each getter returns `normalize.x({ ...parts.x.attrs, id, aria-*, data-state, onClick: () => send(...) })`.

### 1.4 A sigil adapter, modelled on Solid

Solid is the right analog: signals for `bindable`, memos for props/scope, `onCleanup` for teardown, microtask `send`.
A sigil adapter would be the same ~300 lines with `signal()` / `computed()` / scope finalizers. It would be simpler
still if the interpreter moved into core (section 6), so an adapter only supplies `signal`, `batch` and a lifetime.

### 1.5 Ark UI on top of zag

Ark wraps each machine per framework:

- `useDialog(props)` = `useMachine(dialog.machine, { id: useId(), getRootNode, ...props })` then
  `dialog.connect(service, normalizeProps)`. It returns the API.
- `<Dialog.Root>` provides the API through context (`DialogProvider`); `Dialog.RootProvider` accepts an external
  `useDialog()` value. That is the escape hatch for imperative control.
- One component per **anatomy part** (`Dialog.Trigger`, `Dialog.Backdrop`, `Dialog.Positioner`, `Dialog.Content`,
  `Dialog.Title`, …). Each reads the context, calls `api.getXProps()`, `mergeProps(partProps, userProps)`, and renders
  through the `ark.button`/`ark.div` factory.
- `asChild` (React) / `asChild` render-function (Solid/Vue/Svelte) lets the user supply the element; the factory merges
  part props into the child (event handlers chained, `class`/`style` merged). zag's `mergeProps` exists in core for this.
- Presence/animations: a separate `presence` machine (`unmounted → mounted → unmountSuspended`) watches
  `animationend` so exit animations finish before unmount. Ark exposes `lazyMount` / `unmountOnExit`, and parts read
  `data-state="open|closed"`.

## 2. XState v5 (and the v6 beta on `main`)

- `setup({ types, actions, guards, actors, delays }).createMachine({...})`: implementations are named in `setup`, and
  the config references them by string with types inferred.
- Statechart features: hierarchical, **parallel** (`type: "parallel"`), **history** (shallow/deep), final states and
  `onDone`, eventless `always`, **delayed transitions** (`after: { 300: "x" }`, named delays), guards with
  `and/or/not`, `assign` for context, `raise`/`sendTo`/`emit`, `enqueueActions`.
- **Actors**: `createActor(machine).start()`; logic creators `fromPromise`, `fromCallback` (`({ sendBack, receive }) => cleanup`),
  `fromObservable`, `fromEventObservable`, `fromTransition`. **`invoke`** binds an actor to a state: started on
  entry, **stopped on exit**, `onDone`/`onError`. **`spawnChild`/`spawn`** creates actors held in context whose lifetime is
  manual or tied to the parent.
- Typed events through `types: { events: {} as A | B }`; `snapshot.matches`, `snapshot.can(event)`, tags.
- Inspection: `createActor(m, { inspect })` streams `@xstate.event`/`@xstate.snapshot`/`@xstate.actor`; Stately
  Inspector and the visual editor; `@xstate/graph`/model-based testing generates paths.
- `@xstate/store`: a small event-to-context store with no finite states (closer to TEA than to statecharts).
- Size: roughly 13–17 kB min+gz for `xstate`. Interpreter and actor system included; not tree-shakeable below that.
- `@xstate/effect` (in-repo, experimental, targets **XState v6 beta** + Effect 4): `setupEffect({ schemas, actors })`,
  `createEffectLogic({ effect })`, `createEffectActor`. Effects are invoked logic, and the actor lives in an Effect scope.

**zag vs XState.** zag kept XState's config vocabulary (`states`, `on`, `target`, `guard`, `entry`, `exit`, named
implementations) but dropped the actor model, parallel and history states, `after`, `assign` (it uses mutable bindables
instead), and the central interpreter (each adapter has one). It added what UI needs: `props` normalization, controlled
`bindable` context, `scope` for the DOM, `watch`/`track` on props, `connect`, and `normalizeProps`. zag core is a few kB.

## 3. Effect-native statecharts

### 3.1 `@typeonce/effect-machine` (most serious)

- "Schema-first state machines and statecharts for Effect… The goal is to become a core effect module" (README;
  linked to an Effect PR). Packages: core, `-react` (Atom ownership hooks), `-devtools` (visualizer + CLI),
  `oxlint-plugin-effect-machine`.
- Topology: `Machine.state({ fields, states, type: "parallel" })`, events with `Machine.events({ Tag: { field: Schema } })`,
  and also `internalEvents` and `emittedEvents`. **State data lives on the lowest owning state** and is schema-validated;
  the state value is a tagged configuration, not a string.
- Behavior: `Machine.make({ root, events, effects, streams, timers, logic, children }).handle({ initial, states: { X: { on, entry, exit, invoke, always } } })`.
  Transitions: `{ target, data }`, `{ update: { Owner: … } }`, `{ stay }`, `{ reenter }`, `{ history }`, and
  `branches` + `resolve` for conditional outcomes, checked both ways at compile time. `guard: ctx => boolean`.
- Effects: registered Effects/Streams/timers are invoked by `src` with typed `onDone`/`onFailure`/`onElement`.
  "All invocations are owned by their state and cancelled when it exits." Machine lifetime = enclosing `Scope`.
- Full statechart: compound, parallel, `always`, choice, final + `onDone`, shallow/deep history. Hosts:
  `LocalMachine`, `AtomMachine`, `ClusterMachine`. Inspection stream and model testing.
- Maturity: v0.48, "early-release… API may change", breaking changes in minors. `Machine.ts` is ~8.8k lines; the type
  machinery is heavy (paths, `branches`/`resolve` symmetry, `{ decoded: true, data }` descriptors). Entry/exit are
  synchronous commands; async work must be an `invoke`.

### 3.2 `effect-machine` (cevr)

- `State({ Idle: {}, Downloading: { url } })`, `Event({...})` (Schema-backed tagged unions);
  `Machine.make({ state, event, initial }).on(State.Idle, Event.Start, ({ event }) => State.Downloading({ url }))`,
  `.when(state, event, guard, handler)`, `.reenter`, `.immediate`, `.final`.
- Work: `.task` (Effect producing a completion event), `.spawn` (state-owned stream/resource), `.background`
  (actor-owned). The actor model has supervision, persistence, cluster, and `effect-machine/atom` for React/Solid.
- **Flat states**: no hierarchy, parallel or history. Version 0.32 and active. Nice ergonomics (`State.X.with(prev, {...})`),
  but it is an actor/workflow library more than a UI statechart.

### 3.3 Others

- `@xstate/effect`: XState semantics, Effect for services, scopes and tracing. It ties you to XState v6 beta.
- No `Machine` module shipped in `@effect/experimental` for v3 as a statechart. Effect's own reactive primitives
  (`SubscriptionRef`, `Atom`) are stores, not statecharts.

## 4. TEA vs statecharts

Effect UI's `Dialog` (`ui-kit/src/Dialog.ts`) is a good specimen:

```ts
const DialogModel = Schema.Struct({ mounted: Schema.Boolean, started: Schema.Boolean, nestedOpen: Schema.Number,
  trigger: Schema.NullOr(Schema.String), reason: …, openMethod: …, closeMethod: … })
update: {
  ClickedClose: ($, { pointerType }) => $.props.open ? dismiss($, "close-press", methodOf(pointerType)) : $.model,
  PressedEscape: ($) => $.props.open && topmost($.model) ? dismiss($, "escape-key", "keyboard") : $.model,
}
```

Every handler re-checks the implicit "state" (`$.props.open && topmost`). `mounted`/`started` booleans encode
presence phases that a statechart would name.

| Concern | TEA (Elm / Effect UI) | Statechart (zag / XState / effect-machine) |
| --- | --- | --- |
| Impossible states | Representable unless the model is a hand-made tagged union; usually booleans | Finite state value; data can live per state (typeonce, cevr) |
| Which events are valid where | Every message handled everywhere; `if` inside `update` | `on` per state; unhandled = ignored; `can(event)` |
| Guards | Inline conditionals | Named/composable guards, first-match arrays |
| Effects lifetime | Commands/subscriptions computed from the model; cancellation is manual or diff-based | Entry/exit + effects scoped to a state, **cleaned up/interrupted on exit** |
| Delays / timeouts | Subscription or command + message + stale check | `after` (XState), timers (typeonce), effect + cleanup (zag) |
| Parallel modes | Product of fields | `type: "parallel"` regions (not zag) |
| History | Manual | Shallow/deep history (XState, typeonce) |
| Visual tooling | None intrinsic | Stately editor/inspector; typeonce devtools; zag visualizer (debug) |
| Testability | Excellent: `update` is pure | Excellent: pure transition + path/model-based tests |
| DOM concerns | Focus trap, dismissable, scroll lock as subscriptions keyed on model fields | Natural fit: `open.effects = [trapFocus, dismissable, preventScroll]` |
| Presence animations | Booleans like `mounted`/`started` + messages | Dedicated presence machine (`mounted → unmountSuspended → unmounted`) |
| Composition | Nested models + message mapping | Child machines / actors, or one machine per part plus `connect` |
| Learning curve | Low | Medium (zag) to high (XState, typeonce) |

TEA wins on simplicity and pure testability, and statecharts keep both. What TEA lacks is **lifetime**: "while
open, trap focus and listen for outside clicks" is one declaration in zag and a scattered invariant in TEA.

## 5. Side-by-side comparison

| | zag-js | XState v5 | @typeonce/effect-machine | Effect UI TEA |
| --- | --- | --- | --- | --- |
| State value | dotted string union | string/object value | Schema-tagged configuration with per-state data | none (model struct) |
| Events | `{ type }` TS union | TS union via `types` | Schema tagged union | Schema tagged union |
| Context | mutable `bindable`s (controlled/uncontrolled) | immutable `assign` | per-state Schema data + root data | model |
| Hierarchy / parallel / history | yes / no / no | yes / yes / yes | yes / yes / yes | n/a |
| Delays | via effects | `after` | `timers` | manual |
| Async work | effect fn returning cleanup | actors (`invoke`/`spawn`) | Effect/Stream invoke, interrupted on exit | commands |
| UI layer | `connect` + `normalizeProps` + anatomy | none (adapters give `useActor`/`useSelector`) | none (Atom hosts) | `view` + Html |
| Controlled props | first-class (`bindable`, `watch`) | manual | manual | props in `update` |
| Size / weight | tiny core; ~300-line adapter | ~15 kB | large, pre-1.0 | part of Effect UI |
| Effect-native | no | via `@xstate/effect` (v6 beta) | yes | yes |
| Tooling | basic | best (Stately) | devtools + oxlint | none |

### Toggle in each

```ts
// zag
createMachine<ToggleSchema>({
  initialState: ({ prop }) => (prop("defaultPressed") ? "on" : "off"),
  states: { off: { on: { TOGGLE: { target: "on", actions: ["notify"] } } },
            on: { on: { TOGGLE: { target: "off", actions: ["notify"] } } } },
  implementations: { actions: { notify: ({ prop, state }) => prop("onPressedChange")?.(!state.matches("on")) } },
})

// XState v5
setup({ types: { events: {} as { type: "TOGGLE" } } }).createMachine({
  initial: "off", states: { off: { on: { TOGGLE: "on" } }, on: { on: { TOGGLE: "off" } } },
})

// @typeonce/effect-machine
const Root = Machine.state({ states: { Off: {}, On: {} } })
const Events = Machine.events({ Toggle: {} })
Machine.make({ root: Root, events: Events }).handle({
  initial: { target: "Off" },
  states: { Off: { on: { Toggle: { target: "On" } } }, On: { on: { Toggle: { target: "Off" } } } },
})

// Effect UI TEA
Html.component({ name: "Toggle", model: Schema.Struct({ on: Schema.Boolean }), message: Msg, … })
  .make({ init: () => ({ on: false }), update: { Toggled: ($) => $.evolve({ on: !$.model.on }) } })
```

### Dialog in each (core only)

```ts
// zag: DOM concerns are effects scoped to `open`
states: {
  closed: { on: { OPEN: { target: "open", actions: ["invokeOnOpen"] } } },
  open: { entry: ["setInitialFocus"],
          effects: ["trapFocus", "trackDismissableElement", "preventScroll", "hideContentBelow"],
          on: { CLOSE: { target: "closed", actions: ["invokeOnClose", "setFinalFocus"] } } },
}

// XState: the same effects as invoked callback actors (stopped on exit)
open: { invoke: [{ src: "trapFocus" }, { src: "dismissable" }],
        after: { autoCloseMs: "closed" }, on: { CLOSE: "closed" } }
// actors: { trapFocus: fromCallback(({ sendBack }) => { const t = trap(el); return () => t.release() }) }

// @typeonce/effect-machine: Effects/Streams owned by Open
Open: { invoke: { src: "dismissals", onElement: { target: "Closed" }, onDone: { stay: true } },
        on: { Close: { target: "Closed" } } }

// TEA: every handler checks `open`; scoped effects are emulated with model flags
PressedEscape: ($) => $.props.open && topmost($.model) ? dismiss($, "escape-key", "keyboard") : $.model
```

## 6. Recommendation

**Ship a small Effect-native statechart core in sigil, with zag's `machine / connect / anatomy` split.** Don't depend
on XState or effect-machine.

Why not XState: an extra ~15 kB of runtime, a second effect system next to Effect, string-typed events instead
of Schema, and `main` is moving to v6 beta. Its strengths (actors, Stately) matter for app workflows, not for
headless widgets.

Why not effect-machine (typeonce) today: it gives the right semantics (Schema states, Effects interrupted on exit,
parallel/history), but it is pre-1.0, ~9k lines of `Machine.ts`, has no UI layer (no props/controlled
`bindable`/connect/scope), and its type-level API (`branches`/`resolve`, `{ decoded, data }`) would dominate every
component. cevr's has no hierarchy. Revisit typeonce if it lands in Effect core; keep sigil's vocabulary
(`states`, `on`, `target`, `guard`, `entry`, `exit`, `effects`, `after`) close to it and to XState so migration is mechanical.

What to take from each:

- **zag**: `props` defaults, controlled `bindable` context, `watch`, `scope`, `connect(service, normalize)` → per-part
  prop bags, anatomy `data-scope`/`data-part`, DOM effects scoped to states, `presence` machine.
- **effect-machine / XState**: Schema-tagged state value with **per-state data**, Schema events, `after` delays,
  effects as `Effect`s run in a **fiber forked into the state's `Scope`, interrupted on exit**, optional parallel regions later.
- **Effect**: services in `R` (e.g. a `Dom` service providing `Scope`-like DOM access, `FocusTrap`, `Dismissable`),
  `TestClock` for delays, and one interpreter in core rather than per adapter. A renderer adapter only supplies
  `Signal`, `batch` and a lifetime `Scope`.

Scope it to UI: hierarchy + guards + entry/exit + scoped effects + `after` first. Leave parallel regions and history
until a component needs them (zag's 50 machines ship without either).

### API sketch

```ts
import { Data, Duration, Effect, Schema } from "effect"
import { Machine, Signal, type PropBag } from "sigil/machine"

// 1. Protocol: Schema events, tagged-union state with per-state data
const Event = Schema.TaggedUnion({ Toggle: {}, Open: { trigger: Schema.NullOr(Schema.String) }, Close: {}, Dismiss: { reason: Schema.Literals(["escape", "outside"]) } })
type State = Data.TaggedEnum<{ Closed: {}; Open: { trigger: string | null } }>
const State = Data.taggedEnum<State>()

interface DialogProps { readonly open?: boolean; readonly defaultOpen?: boolean; readonly modal: boolean; readonly autoClose?: Duration.Input; readonly onOpenChange?: (open: boolean) => void }

// 2. Machine: pure data + Effects, no DOM framework
export const dialog = Machine.make({
  name: "dialog",
  props: (p: Partial<DialogProps>): DialogProps => ({ modal: true, ...p }),
  events: Event,
  initial: ({ prop }) => (prop("open") ?? prop("defaultOpen") ? State.Open({ trigger: null }) : State.Closed()),
  context: ({ bindable, prop }) => ({
    open: bindable({ value: prop("open"), default: false, onChange: (v) => prop("onOpenChange")?.(v) }),
  }),
  watch: ({ track, send, prop }) => track(() => prop("open"), (open) => send(open ? Event.cases.Open.make({ trigger: null }) : Event.cases.Close.make())),
  states: {
    Closed: {
      on: {
        Open: ({ event }) => State.Open({ trigger: event.trigger }),
        Toggle: () => State.Open({ trigger: null }),
      },
    },
    Open: {
      tags: ["overlay"],
      entry: ({ dom, state }) => dom.focusFirst("content", { returnTo: state.trigger }),
      // Each effect forks into the Open scope and is interrupted on exit: no cleanup bookkeeping.
      effects: [
        ({ dom, prop }) => (prop("modal") ? dom.trapFocus("content") : Effect.void),
        ({ dom, send }) => dom.dismissable("content", (reason) => send(Event.cases.Dismiss.make({ reason }))),
        ({ dom, prop }) => (prop("modal") ? dom.lockScroll : Effect.void),
      ],
      after: [{ delay: ({ prop }) => prop("autoClose"), to: () => State.Closed() }], // skipped when undefined
      exit: ({ dom }) => dom.restoreFocus,
      on: {
        Close: () => State.Closed(),
        Toggle: () => State.Closed(),
        Dismiss: [{ guard: ({ prop }) => prop("modal"), to: () => State.Closed() }],
      },
    },
  },
})

// 3. Connect: Service -> anatomy prop bags (renderer-neutral, normalized by the adapter)
export const parts = Machine.anatomy("dialog", ["trigger", "backdrop", "content", "title", "closeTrigger"])
export const connect = (s: Machine.Actor<typeof dialog>, n: Machine.Normalize) => {
  const open = s.state.matches("Open") // reads a Signal: fine-grained reactive
  return {
    open,
    setOpen: (v: boolean) => s.send(v ? Event.cases.Open.make({ trigger: null }) : Event.cases.Close.make()),
    trigger: (): PropBag<"button"> => n.button({ ...parts.trigger.attrs, id: s.scope.id("trigger"), "aria-expanded": open,
      "aria-controls": s.scope.id("content"), "data-state": open ? "open" : "closed", onClick: () => s.send(Event.cases.Toggle.make()) }),
    content: (): PropBag<"div"> => n.element({ ...parts.content.attrs, id: s.scope.id("content"), role: "dialog",
      "aria-modal": s.prop("modal"), hidden: !open, "data-state": open ? "open" : "closed" }),
  }
}

// 4. Running it: one interpreter in core; renderer supplies Signal + lifetime Scope
const program = Effect.gen(function* () {
  const service = yield* Machine.start(dialog, { modal: true }) // Scope-owned; closing it runs exits
  const api = Signal.computed(() => connect(service, sigilNormalize))
  return api
})
```

Core semantics to implement (~400–600 lines):

1. `state: Signal<State>`; `send` enqueues on a mailbox; transitions run to completion, then signals are written in one `batch`.
2. On transition: interrupt the exiting states' child `Scope`s (effects and `after` timers are fibers in them) →
   `exit` → transition actions → create the entering `Scope`s → `entry` → fork `effects`/`after`. `reenter` closes and reopens.
3. Guards: arrays, first match wins; `guard.and/or/not`. Unhandled events are ignored (debug log in dev).
4. `bindable` = controlled/uncontrolled Signal (zag semantics), `watch` = signal effect inside the machine Scope.
5. `Machine.transition(machine, state, event)` is pure for tests; delays are tested with `TestClock`.
6. `inspect` stream (`Stream<Inspection>`) for devtools; machine definitions are data, so a visualizer can read them.
