# Machines

Machines are the only writers of app state. They are
[`effect-machine`](https://github.com/cevr/effect-machine) machines: states and events are Schema tagged
unions, and work that belongs to a state (`.spawn`, `.task`, `.timeout`) is interrupted when the state is
left. sigil adds what a UI needs around them: element ids, an anatomy, and a handle every renderer can read.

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

Machine work reads services like any Effect. `Elements` is the one sigil provides: the stable ids and DOM
lookup of this actor's parts, so focus and dismissal code stays independent of the renderer.

## Testing

Transition paths are checked without running any work:

```ts snippets/machines.test.ts
const result = yield* simulate(timer, [TimerEvent.Start, TimerEvent.Stop])
assert.deepStrictEqual(
  result.states.map((state) => state._tag),
  ["Idle", "Running", "Idle"],
)
```

An **actor** is a running machine. Timeouts are tested with `TestClock`:

```ts snippets/machines.test.ts
const actor = yield* Machine.spawn(timer)
yield* actor.start
yield* actor.call(TimerEvent.Start)
yield* TestClock.adjust(499)
assert.isTrue(actor.client.matches("Running"))
```

## connect and bind

`connect` reads a **handle** and returns the component's API: one function per **part** that returns its
props. The **anatomy** stamps `data-component` and `data-part`; `handle.elements` gives stable ids.
`handle.send` has one **sender** per event of the machine's event Schema: `timer.send.Start()`, and for an
event with fields `send.Open({ by })`, typed by those fields.

```ts snippets/machines.test.ts
const parts = anatomy("timer", ["root", "toggle"])

const connect = (
  timer: Handle<typeof TimerState.Type, typeof TimerEvent.Type>,
) => ({
  root: () => ({ ...parts.root, "data-state": timer.state()._tag }),
```

`useMachine` is an Effect yielded in a component body. It spawns an actor with the component's services and its
own `Elements`, and stops it when the component is removed. The machine's other services become the
component's, so `render` requires them. It returns a `MachineHandle`: the `Handle` that `connect` reads, plus
`select` and `project`, the fine-grained readers of the actor's state (see [State](01-state.md)). The actor is
the only writer of that state. `bind` spreads part props:

```ts snippets/machines.test.ts
const api = connect(yield* useMachine(timer, { name: "timer" }))
return h.div({ bind: api.root }, h.button({ bind: api.toggle }, "toggle"))
```

## Kit components

`@sigil/kit` ships `Dialog` and `Tabs` built this way. Each exports its `State` and `Event` schemas, an
options service, and `setup(input)`, which every renderer's `useMachine` takes:

```ts
const dialog = Dialog.setup({ autoCloseMs: 10_000 })
const api = Dialog.connect(yield* useMachine(Dialog.machine, dialog), dialog)
```

A controlled prop is an event: call `dialog.setOpen(open)` when your `open` prop changes. The same `connect`
works in React and effect/ui ([adapters](07-adapters.md)).
