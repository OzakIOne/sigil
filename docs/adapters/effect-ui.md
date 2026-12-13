# sigil inside effect/ui

`@sigil/effect-ui` ([packages/effect-ui/src](../../packages/effect-ui/src)) runs sigil's renderer-agnostic
pieces inside an `effect/ui` (effect@4.2.0) app. This is the other direction from `sigil/dom`. The demo is
[examples/effect-ui-kit](../../examples/effect-ui-kit): kit `Tabs` and `Dialog` machines with effect/ui
markup, plus a sigil island. [Tests](../../packages/effect-ui/test/effect-ui.test.ts): tabs by click and
keys (`HtmlPlay` on `TestHost`); dialog work, focus return and stop on unmount, and the island's render, new args,
values sent back and dispose (`BrowserHost` on happy-dom).

## 1. Machine binding: `MachineBinding.make(machine, name)`

kit machines are `effect-machine` machines whose states and events are Schemas (`Tabs.TabsState`,
`Tabs.TabsEvent`, `Dialog.DialogState`, …). effect/ui has four extension points: Commands, Subscriptions,
mounts and per-instance Layers. The binding uses three of them:

| Need                                              | effect/ui mechanism                                                                                                                                                                                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a running actor, per instance, stopped on unmount | `Component.provide((props) => binding.layer(Tabs.setup(input), props.id))`. A props-function provide builds per instance in the instance Scope; an `acquireRelease` runs `Machine.spawn` + `start` with `Elements` and the setup's options, and stops the actor |
| state into the Model                              | `subscriptions: () => [binding.changes((s) => Msg.Changed({ state: s }))]`, a Stream over `actor.changes` (it starts with the current state)                                                                                                                    |
| events into the actor                             | a silent `Command.Service` (`binding.send(events)`) whose Layer captures the per-instance actor and calls `actor.client.send`; its args Schema is the machine's own `eventSchema`                                                                               |

```ts
const TabsMachine = MachineBinding.make(Tabs.machine, "tabs")
const setup = Tabs.setup({ values })
const Msg = UiSchema.TaggedEnum({
  ChangedTabs: { state: Tabs.TabsState }, // kit's Schemas, used as they are
  SentTabs: { events: Schema.Array(Tabs.TabsEvent) },
})

// in Html.component({ model: Schema.Struct({ tabs: Tabs.TabsState }), … }).make({ ... }):
init: () => ({ tabs: Tabs.TabsState.Ready(setup.input) }), // pure
update: {
  ChangedTabs: ($, { state }) => $.evolve({ tabs: state }),
  SentTabs: ($, { events }) => $.run(TabsMachine.send(events)),
},
subscriptions: () => [TabsMachine.changes((s) => Msg.ChangedTabs({ state: s }))],
view: (h, model) => {
  const { handle, spread } = TabsMachine.view({ state: model.tabs,
    id: h.props.id, sent: (events) => Msg.SentTabs({ events }) })
  const tabs = Tabs.connect(handle, setup) // kit's own connect, unchanged
  return spread(h.div, tabs.list()).children(values.map((v) =>
    spread(h.button.key(v), tabs.trigger(v)()).children(v)))
},
// and on the component:
Component.provide((props: { readonly id: string }) => TabsMachine.layer(setup, props.id))
```

A click: the host sends `SentTabs([Select])`; `update` runs `Send` (synchronously, in the listener);
`actor.client.send` transitions; `actor.changes` offers `ChangedTabs`; the next flush renders `aria-selected`.

The Dialog's work owned by `Open` (Escape and outside-pointer listeners, focus in, focus trap, focus back to
the trigger, scroll lock, all through the browser's host effects, `domEffects`, which the instance Layer
provides) and its `.background` (`onOpenChange`) run as written, in the actor inside the instance Layer.
effect/ui never sees them: an Escape on `document` changes the actor's state, and the Model follows. The test
checks this: Escape closes the dialog, focus returns to the trigger, and after unmounting an open dialog an
Escape reports nothing (its listener went away with the actor).

### `spread`: normalizing kit's bindings

kit's `connect` needs a `Handle`. A view only has the Model, so `view()` builds a Handle whose `state()` is the
mirrored state, whose `elements` are `makeElements(name, id)` (the same ids the actor's `Elements` uses), and
whose senders (`makeSenders(machine.eventSchema, record)`) only record. `handle.actor` is the live `ActorRef`,
looked up by id when a callback reads it. `spread(builder, binding)` normalizes the binding with sigil's DOM
`normalize` (the web's attributes) and applies the result:

- A `string`, `number` or `true` value becomes `.attr(key, …)`. `false` and `undefined` remove the attribute.
- An `onX` callback becomes `.on("x", payload => …, { preventDefault: true })`. The handler replays the
  callback with the payload (`onPress` as `onClick`; `onKey` gets effect/ui's keydown payload, already a key
  press: `{ key, shift, ctrl }`). If the callback recorded events, it returns `Sent({ events })`. Otherwise it
  returns `undefined`, so the host leaves the event alone.

kit's key handling, ids, ARIA and `data-state` are reused as they are; nothing is rewritten per component.

## 2. Island binding: `Island.make(name, argsFields, render)`

`render(args, emit)` builds a sigil view. `Island.make` wraps it in `Mount.makeStream`:

```ts
const Tally = Island.make(
  "Tally",
  { step: Schema.Number },
  (args, emit: (n: number) => void) =>
    sigil.button({ onClick: () => emit(args().step) }, () => `+${args().step}`),
)
// effect/ui view:
h.div.onMount(Tally({ step }).pipe(Mount.map((n) => Msg.Added({ n }))))
```

- **Body**: `render(component(() => …)(), node)` from `sigil/dom`, run in the mount's Scope. The view is
  built under a fresh sigil owner, with the component's Effect services, so `Effect.forkScoped` or `resource`
  inside the island can use them. It must run inside `component`: building the view outside it leaves
  `onCleanup` without an owner.
- **Props in**: the mount's `changes` Stream is read with `fromStream(changes, initial)`, an inbound value, not
  app state. effect/ui compares args with the Schema equivalence, so only a real change reaches sigil, and only
  the regions that read `args()` update. The `<button>` node stays the same (tested).
- **Events out**: `emit` goes to `Queue.offerUnsafe`, then the Stream, `Mount.map`, a message.
- **Dispose**: the mount Scope closes when the element leaves the view, which closes `render`'s Scope: the
  owner is disposed and the nodes removed (tested with `onCleanup`).

## 3. Mismatches between state machines + callbacks and TEA messages

### Handled by effect-machine

- **One Schema per state and event.** States and events are kit's Schemas (`State(...)`/`Event(...)`). Messages,
  the Model and the `Send` args use them directly; the example and the test declare none. Their types are
  `Schema.Codec<Variants & Brand, unknown>`: the brand works as a Model field, a message field and Command
  args (tsc, tests and the example build agree). A hand-written `Schema.TaggedStruct("Ready", …)` is
  rejected, because it lacks the brand: only values built by kit's constructors or decoded by kit's Schema
  fit. One limit: the Encoded side is typed `unknown`, so code that encodes a Model or a message (devtools,
  SSR) gets no typed encoded payload.
- **One id format.** The view and the actor both call sigil's `makeElements(name, id)`.
- **The real actor in the view.** The `Handle` carries no props, subscribe or tag queries. `handle.actor`
  is the real `ActorRef`, kept in a per-binding map from id to actor while the Layer lives.
- **Event Schema.** `make` takes the event Schema from `machine.eventSchema`.

### Open

1. **Events are data in effect/ui and callbacks in kit.** effect/ui handlers return a message from a plain
   payload (`{ key, shift, … }`), never a DOM event. kit bags hold closures that call `send` and
   `event.preventDefault()`. `spread` bridges the two by replaying the callback against a recording `send`.
   This works because kit prevents the default exactly when it sends, which matches effect/ui's "a returned
   message prevents". A kit handler that reads `event.target`, or prevents without sending, would break.
   A handler that reads the actor right after sending sees the state from before: on an arrow key, kit's
   tabs focus the trigger that was selected, not the new one, because the event is only recorded.
2. **The initial state is written by the component.** `init` is pure and runs before the Layer, and
   `effect-machine` does not expose a machine's `initial(input)` when it takes an input (`machine.initial`
   is `undefined`; only the internal `_initial` exists). So `init` builds it with kit's constructors
   (`Tabs.TabsState.Ready(setup.input)`, `Dialog.DialogState.Closed`). The first `Changed` replaces it with
   the actor's state, so a mismatch only shows for one flush.
3. **Callbacks in input** (`onValueChange`, `onOpenChange`) cannot be props: props are Schemas and the Layer
   is built once. Pass them in `setup`, or use `$.emit` on `Changed`. Controlled props (`value`, `open`) are
   not wired: calling `dialog.setOpen(open)` on a prop change would need a keyed provide or a Command.
4. **Two sources of state.** The live state is in the actor and the Model has a copy that lags by one
   Subscription hop. `update` must not branch on the Model to predict a transition. Send the event and let
   the actor decide.
5. **Timing.** sigil commits state and DOM in the same `send`. In effect/ui the DOM changes one flush later.
   The Dialog focuses its content once it is visible (`whenVisible`). This works on happy-dom (asserted),
   **not verified in a browser** here.
6. **Unmount does not wait for the stop.** The release calls `actor.client.stop()`, which forks the stop.
   Awaiting `actor.stop` hangs the `TestHost` teardown (observed: the tabs test never finishes): the stop
   runs on a detached fiber, and the host's test Scheduler likely does not drive it after the test ends.
   On `BrowserHost` both work.
7. **Machine effects assume the real DOM.** On `TestHost` (Play) `elements.get` finds nothing. Tabs still
   pass there; the Dialog test needs `BrowserHost`.

## 4. effect/ui versus sigil for this

- **Better in effect/ui**: lifetimes come from the framework (per-instance Layers, keyed Subscriptions,
  mount Scopes), so the actor's stop is one `acquireRelease`. `HtmlPlay` drives the real Command, Layer and
  Subscription with role locators, and the message log shows `SentTabs`/`ChangedTabs` as kit's own data.
  Island args are compared by Schema before they reach sigil.
- **Worse in effect/ui**: every interaction takes two messages and two passes (`Sent`, then `Changed`),
  and the whole component view is re-run and diffed where sigil patches one attribute. The event bridge
  and the one-flush lag come from TEA, not from the binding. Mount bodies don't run on `TestHost`, so
  islands are tested on `BrowserHost` + happy-dom with real sleeps.

## 5. Core changes that would help (not made: outside this package)

- `effect-machine`: a public `initial(input)` for machines with an input, so `init` can stay pure without
  repeating the machine's first state (mismatch 2).
- kit `connect`: optionally emit **event descriptors** (`onPress: { _tag: "Toggle" }` and a key table
  `{ ArrowRight: Move(next) }`) next to the callbacks. Message-based renderers could then map them without
  replaying closures.
- kit `setup`: return the initial state next to `input`, which would also cover mismatch 2.

## 6. Lessons

- The **per-instance Layer** is effect/ui's home for an external store such as an actor. A Command lives for one event,
  Commands cannot reach a Subscription's resources, and `UiAtom` would need a registry and an
  instance-keyed family.
- A Subscription that offers the current value first avoids a separate "load initial state" step.
  `init` stays pure, which keeps SSR possible.
- One `connect` serves React, sigil, the terminal and effect/ui because bindings name no platform and their
  callbacks only send events; each renderer's `normalize` does the rest.
