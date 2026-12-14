# Machines

Machines are the only writers of app state. `sigil/machine` defines them (`Machine.make`, `State`, `Event`)
and runs them: states and events are Schema tagged unions, and work that belongs to a state (`.spawn`,
`.task`, `.timeout`) is interrupted when the state is left. sigil adds what a UI needs around them: element ids, an anatomy, and a handle every renderer can read.

There are two ways to write one. One value, with or without the work that submits it, is a `valueMachine` (see
[State](01-state.md)). States that carry different data, such as a dialog, a wizard or a connection that
retries, get a statechart written with `Machine.make`. Component behaviour lives in such a machine, separate from
markup, as in zag-js.

```ts snippets/machines.test.ts
const TimerState = State({
  Idle: {},
  Running: { limitMs: Schema.Number },
})
const TimerEvent = Event({ Start: {}, Stop: {} })

const timer = Machine.make({
  name: "timer",
  state: TimerState,
  event: TimerEvent,
  initial: TimerState.Idle,
})
  .on(TimerState.Idle, TimerEvent.Start, () =>
    TimerState.Running({ limitMs: 500 }),
  )
  .on(TimerState.Running, TimerEvent.Stop, () => TimerState.Idle)
  .spawn(TimerState.Running, () =>
    Effect.gen(function* () {
      const elements = yield* Elements
      yield* Effect.logInfo(`ticking in #${elements.id("root")}`)
    }),
  )
  .timeout(TimerState.Running, {
    duration: (state) => state.limitMs,
    event: TimerEvent.Stop,
  })
```

Machine work reads services like any Effect. sigil provides two: `Elements`, the stable ids of this actor's
parts, and `HostEffects`, the platform work of the host it runs on (moving focus, a focus trap, key presses,
a press outside, a scroll lock), named by those ids. A machine that uses only them runs unchanged on every
host: the DOM, a terminal, React.

## Testing

Transition paths are checked without running any work:

```ts snippets/machines.test.ts
const result = yield* simulate(timer, [TimerEvent.Start, TimerEvent.Stop])
assert.deepStrictEqual(
  result.states.map((state) => state._tag),
  ["Idle", "Running", "Idle"],
)
```

An **actor** is a running machine. `useMachine` runs one for a component; `Actor.make` runs one for whatever
Scope it is given (a service's Layer, a test), with the same handle. Timeouts are tested with `TestClock`:

```ts snippets/machines.test.ts
const actor = yield* Actor.make(timer)
actor.send.Start()
yield* TestClock.adjust(499)
assert.isTrue(actor.matches("Running"))
```

An Effect that needs a machine's answer waits for it with `until`: it succeeds with the first state the handle
shows that passes (the current one included), and interrupting it stops waiting. A `Router.block` that asks a
`Leaving` state waits with `form.until((state) => state._tag !== "Leaving")`.

```ts snippets/machines.test.ts
    // Succeeds with the first state shown that passes; interrupting it stops waiting.
    const stopped = yield* Effect.forkChild(
      actor.until((state) => state._tag === "Idle"),
    )
    yield* TestClock.adjust(500)
    assert.strictEqual((yield* Fiber.join(stopped))._tag, "Idle")
```

## connect and bind

`connect` reads a **handle** and returns the component's API: one function per **part** that returns its
**binding**, renderer-neutral props: `role`, `label`, `expanded`, `selected`, `pressed`, `controls`,
`hidden`, `tabStop`, `onPress`, `onKey`. The **anatomy** gives each part its `component` and `part` names;
`handle.elements` gives stable ids.
`handle.send` has one **sender** per event of the machine's event Schema: `timer.send.Start()`, and for an
event with fields `send.Open({ by })`, typed by those fields.

```ts snippets/machines.test.ts
const parts = anatomy("timer", ["root", "toggle"])

const connect = (
  timer: Handle<typeof TimerState.Type, typeof TimerEvent.Type>,
) => ({
  root: (): Binding => ({ ...parts.root, state: timer.state()._tag }),
```

`useMachine` is an Effect yielded in a component body. It spawns an actor with the component's services and its
own `Elements`, and stops it when the component is removed. The machine's other services become the
component's, so `render` requires them. It returns a `MachineHandle`: the `Handle` that `connect` reads, plus
`select` and `project`, the fine-grained readers of the actor's state (see [State](01-state.md)). The actor is
the only writer of that state. `bind` takes a part's binding, and the host **normalizes** it to its own props:
the DOM's are `aria-pressed`, `data-part`, `onClick` and `tabindex`, a terminal's keep `onPress` and `onKey`
for its focus model:

```ts snippets/machines.test.ts
const api = connect(yield* useMachine(timer))
return h.div({ bind: api.root }, h.button({ bind: api.toggle }, "toggle"))
```

## Kit components

`@sigil/kit` ships `Dialog` and `Tabs` built this way. A component body runs one with one call: `use` starts
its actor with the component and returns the API, one binding per part, with the actor's `handle`:

```ts
const dialog = yield* Dialog.use({ autoCloseMs: 10_000 })
```

Each also exports its `State` and `Event` schemas, an options service, `machine`, `setup(input)` and
`connect(handle, setup)`: what an adapter with its own `useMachine` (React, effect/ui) puts together.

A controlled prop is an event: call `dialog.setOpen(open)` when your `open` prop changes. The same machine and
`connect` work in React, effect/ui and the terminal ([adapters](07-adapters.md)); each component's keyboard
and ARIA contract is in `docs/kit/`.
