# State

App state lives in **machines**. A machine holds its state as Schema data. An **event** changes it through a
**transition**, and nothing else does. A view reads the state through the machine's **handle**: `select` for a
few values, `project` for big state such as lists.

Most components need one of two short forms from `sigil/machine`. A component with real states (open and
closed, idle and running) gets a hand-written statechart (see [Machines](05-machines.md)). All three are
[`effect-machine`](https://github.com/cevr/effect-machine) machines run by `useMachine`.

## A value machine

`valueMachine` holds one value and the events that change it. `update` is a pure function from the value and
an event to the next value, like Elm's `update`:

```ts snippets/state.test.ts
const CounterEvent = Event({
  Increment: {},
  SetStep: { step: Schema.Number },
})

const counter = valueMachine({
  value: Schema.Struct({ count: Schema.Number, step: Schema.Number }),
  initial: { count: 0, step: 1 },
  event: CounterEvent,
  update: (value, event) =>
    event._tag === "Increment"
      ? { ...value, count: value.count + value.step }
      : { ...value, step: event.step },
})
```

Its one state is `{ _tag: "Value", value }`. `initial` may also be a function of the `useMachine` input.

```ts snippets/state.test.ts
const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.value.count)
    return h.button(
      { onClick: () => handle.send(CounterEvent.Increment) },
      "clicked ",
      count,
      " times",
    )
  }),
)
```

Every change has a name, the event, and the event log records each transition.

## A task machine

`taskMachine` is one piece of work the user starts, such as a save. `Run` goes from `Idle` to `Running`, where
`run` works. It ends in `Done` (with `value`) or `Failed` (with `error`). `Run` starts again from either, and
`Reset` goes back to `Idle`. `Running` has no `Run` transition, so a double click saves once. Removing the
component interrupts the run.

```ts snippets/state.test.ts
const save = taskMachine({
  input: Schema.String,
  success: Schema.Number,
  run: (title: string) => Effect.succeed(title.length).pipe(Effect.delay(10)),
})

const SaveButton = component(() =>
  Effect.gen(function* () {
    const saving = yield* useMachine(save)
    return h.button(
      {
        disabled: saving.select((state) => state._tag === "Running"),
        onClick: () => saving.send(save.run("groceries")),
      },
      saving.select((state) =>
        state._tag === "Done" ? `saved ${state.value} letters` : state._tag,
      ),
    )
  }),
)
```

`save.run(input)` and `save.reset` are its events. `input`, `success` and `failure` are Schemas (`Void`,
`Unknown`, `Unknown` by default); give them when the state must be encoded, for server rendering. The services
`run` needs become the component's. See [Effects](02-effects.md#work-the-user-causes).

## select

`handle.select(f, equals?)` is an accessor of `f(state)` that notifies only when its value changes
(`Equal.equals` by default, so equal data is equal). Changing `step` does not rerun what reads `count`:

```ts snippets/state.test.ts
handle.send(CounterEvent.SetStep({ step: 5 })) // count is still 0
handle.send(CounterEvent.Increment)

expect(seen).toEqual([0, 5])
```

## project

`handle.project(f?, { key })` is a **projection** of `f(state)` (the whole state by default): a read-only tree.
Reading a property subscribes to that property alone. Arrays are matched by `key`, an item's `id` by default, so
a row keeps its projection and `For` keeps its nodes while it stays in the list.

```ts snippets/state.test.ts
const todos = valueMachine({
  value: Schema.Array(Todo),
  initial: [
    { id: 1, title: "write", done: false },
    { id: 2, title: "ship", done: false },
  ],
  event: TodosEvent,
  update: (list, event) =>
    event._tag === "Toggle"
      ? list.map((todo) =>
          todo.id === event.id ? { ...todo, done: !todo.done } : todo,
        )
      : [event.todo, ...list],
})
```

```ts snippets/state.test.ts
const TodoList = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project((state) => state.value)
    return h.ul(
      For({
        each: items,
        key: (todo) => todo.id,
        children: (todo) =>
          h.li(
            {
              class: () => (classRuns++, todo.done ? "done" : "open"),
              onClick: () => list.send(TodosEvent.Toggle({ id: todo.id })),
            },
            todo.title,
          ),
      }),
    )
  }),
)
```

`update` builds a whole new list, and only the binding that read the toggled row's `done` runs again:

```ts snippets/state.test.ts
ship!.click()

expect(ship!.className).toBe("done")
expect(classRuns).toBe(1) // only row 2's class binding ran
expect(write!.className).toBe("open")
```

Renaming row 500 of 10,000 writes one text node, and `For` does not walk the list
([fine-grained.test.ts](../../packages/sigil/test/fine-grained.test.ts)). A projection's properties are
`readonly` in its type (`Projected<A>`), and writing one throws: send an event instead.

```ts snippets/state.test.ts
expect(() => {
  ;(items()[0] as { done: boolean }).done = true
}).toThrow(/read-only/)
list.send(TodosEvent.Toggle({ id: 1 }))
expect(items()[0]!.done).toBe(true)
```

## Read-only inputs

`sigil/signal` derives from what machines hold and reacts to it. None of it writes app state. A **computed**
derives a value, a **watcher** (`watch`) reruns when what it read changes, and every computation is an
**owner**: disposing it disposes what it created and runs its `onCleanup`s.

```ts snippets/state.test.ts
const count = handle.select((state) => state.value.count)
const double = computed(() => count() * 2)
const dispose = owner((dispose) => {
  watch(() => {
    const value = double()
    log.push(`double is ${value}`)
    onCleanup(() => log.push(`left ${value}`))
  })
  return dispose
})

handle.send(CounterEvent.Increment)
dispose()
handle.send(CounterEvent.Increment)

expect(log).toEqual(["double is 0", "left 0", "double is 2", "left 2"])
```

`untrack(fn)` reads without subscribing. `selector(source)` returns `isSelected(key)`: moving the selection
reruns two bindings, not one per row.

```ts snippets/state.test.ts
const isSelected = selector(handle.select((state) => state.value.count))
```

The other inputs come from outside the app and are read-only too: `resource` and `query.use` (data that
depends on accessors), loader data (`match.data()`), `fromStream` and `sse` (streams). `getOwner` and
`runWithOwner` carry the current owner into a callback.

## Passing values down

A value that everything below needs is an Effect service, given to a subtree with `provideService` (see
[Effects](02-effects.md#services-for-a-subtree)). A child that shows a machine's state receives the accessor
from `select` or `project` as a prop.
