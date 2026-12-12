# State

App state lives in **machines**. A machine holds its state as Schema data; an **event** changes it through a
**transition**, and nothing else does. A view reads state through its machine's **handle**: `select` for a
few values, `project` for large state such as lists.

```ts snippets/state.test.ts
const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.count)
    return h.button(
      { onClick: () => handle.send(CounterEvent.Increment) },
      "clicked ",
      count,
      " times",
    )
  }),
)
```

The machine is an [`effect-machine`](https://github.com/cevr/effect-machine) machine (see
[Machines](05-machines.md)):

```ts snippets/state.test.ts
const counter = Machine.make({
  state: CounterState,
  event: CounterEvent,
  initial: CounterState.Counting({ count: 0, step: 1 }),
})
  .on(CounterState.Counting, CounterEvent.Increment, ({ state }) =>
    CounterState.Counting.with(state, { count: state.count + state.step }),
  )
  .on(CounterState.Counting, CounterEvent.SetStep, ({ state, event }) =>
    CounterState.Counting.with(state, { step: event.step }),
  )
```

Every change has a name, the event, and the event log records each transition. Async work the user causes is
a `.task` of a state, so leaving the state interrupts it (see [Effects](02-effects.md#work-the-user-causes)).

## select

`handle.select(f, equals?)` is an accessor of `f(state)` that notifies only when its value changes
(`Equal.equals` by default, so structurally equal data is equal). Changing `step` does not rerun what reads
`count`:

```ts snippets/state.test.ts
handle.send(CounterEvent.SetStep({ step: 5 })) // count is still 0
handle.send(CounterEvent.Increment)

expect(seen).toEqual([0, 5])
```

## project

`handle.project(f?, { key })` is a **projection** of `f(state)` (the whole state by default): a read-only tree
in which reading a property subscribes to that property alone. Arrays are matched by `key`, an item's `id` by
default, so a row keeps its projection and `For` keeps its nodes while it stays in the list.

```ts snippets/state.test.ts
const TodoList = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project((state) => state.todos)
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

The transition builds a whole new list, and only the binding that read the toggled row's `done` runs again:

```ts snippets/state.test.ts
ship!.click()

expect(ship!.className).toBe("done")
expect(classRuns).toBe(1) // only row 2's class binding ran
expect(write!.className).toBe("open")
```

Renaming row 500 of 10,000 writes one text node, and `For` does not walk the list
([fine-grained.test.ts](../../packages/sigil/test/fine-grained.test.ts)). A projection's properties
are `readonly` in its type (`Projected<A>`), and writing to one throws: send an event instead.

```ts snippets/state.test.ts
expect(() => {
  ;(items()[0] as { done: boolean }).done = true
}).toThrow(/read-only/)
list.send(TodosEvent.Toggle({ id: 1 }))
expect(items()[0]!.done).toBe(true)
```

## Read-only inputs

`sigil/signal` derives from what machines hold and reacts to it; none of it writes app state. A **computed**
derives a value, a **watcher** (`watch`) reruns when what it read changes, and every computation is an
**owner**: disposing it disposes what it created and runs its `onCleanup`s.

```ts snippets/state.test.ts
const count = handle.select((state) => state.count)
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

`untrack(fn)` reads without subscribing the current computation. `selector(source)` returns `isSelected(key)`:
moving the selection reruns two bindings, not one per row.

```ts snippets/state.test.ts
const isSelected = selector(handle.select((state) => state.count))
```

The other inputs come from outside the app and are read-only too: `resource` and `query.use` (data that
depends on accessors), loader data (`match.data()`), `fromStream` and `sse` (streams). `getOwner` and
`runWithOwner` carry the current owner into a callback.

## Passing values down

A value that everything below needs is an Effect service, given to a subtree with `provideService` (see
[Effects](02-effects.md#services-for-a-subtree)). A child that shows a machine's state receives the accessor
from `select` or `project` as a prop.
