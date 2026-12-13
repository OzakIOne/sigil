# State

App state lives in **machines**. A machine holds its state as Schema data. An **event** changes it through a
**transition**, and nothing else does. A view reads the state through the machine's **handle**: `select` for a
few values, `project` for big state such as lists.

There are two ways to write a machine. When the component holds one value, with or without the work that
submits it, use `valueMachine` from `sigil/machine`. When its states carry different data (a dialog, a wizard,
a connection that retries), write the statechart with `Machine.make` (see [Machines](05-machines.md)). Both are
[`effect-machine`](https://github.com/cevr/effect-machine) machines run by `useMachine`.

## A value machine

`valueMachine` holds one value and the events that change it. `on` names each event and how it changes the
value, purely: an event without fields is a function of the value, one with fields is
`fields(schema, (value, fields) => next)`.

```ts snippets/state.test.ts
const counter = valueMachine({
  value: Schema.Struct({ count: Schema.Number, step: Schema.Number }),
  initial: { count: 0, step: 1 },
  on: (fields) => ({
    Increment: (value) => ({ ...value, count: value.count + value.step }),
    SetStep: fields({ step: Schema.Number }, (value, { step }) => ({
      ...value,
      step,
    })),
  }),
})
```

The handle has one **sender** per event, typed by its fields: `handle.send.Increment()`,
`handle.send.SetStep({ step })`. Its one state is `{ _tag: "Idle", value }`, and `handle.value` is an accessor
of the value. `initial` may also be a function of the `useMachine` input.

```ts snippets/state.test.ts
const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((state) => state.value.count)
    return h.button(
      { onClick: () => handle.send.Increment() },
      "clicked ",
      count,
      " times",
    )
  }),
)
```

Every change has a name, the event, and the event log records each transition.

## A value and the work that submits it

Give `valueMachine` a `run` and it also holds the work that uses the value, such as a form's field and its
submit. `handle.run()` goes from `Idle` to `Running`, where `run` works on the current value. It ends in `Done`
(with `result`) or `Failed` (with `error`); every state keeps `value`. While `Running`, events and `run` are
ignored: the field is locked and a double click submits once. After `Done` or `Failed`, an event goes back to
`Idle`, and so does `handle.reset()`. Removing the component interrupts the work. `handle.running`,
`handle.result` and `handle.error` are accessors.

```ts snippets/state.test.ts
const titleForm = valueMachine({
  value: Schema.String,
  initial: "",
  on: (fields) => ({
    Typed: fields({ title: Schema.String }, (_, { title }) => title),
  }),
  run: (title) => Effect.succeed(title.length).pipe(Effect.delay(10)),
  success: Schema.Number,
})

const TitleForm = component(() =>
  Effect.gen(function* () {
    const form = yield* useMachine(titleForm)
    return h.div(
      h.input({
        value: form.value,
        disabled: form.running,
        onInput: (event) =>
          form.send.Typed({ title: (event.target as HTMLInputElement).value }),
      }),
      h.button({ onClick: () => form.run() }, () =>
        form.running()
          ? "saving"
          : form.result() === undefined
            ? "save"
            : `saved ${form.result()} letters`,
      ),
    )
  }),
)
```

`success` and `failure` are the Schemas of what `run` returns and fails with (`Unknown` by default); give them
when the state must be encoded, for server rendering. When the work also needs something read at the click,
such as where to go next, `arg` is its Schema and `handle.run(arg)` passes it: `run: (value, arg) => …`. Any
event name is free; the machine's own events start with `$` and get no sender. The services `run` needs become
the component's. See [Effects](02-effects.md#work-the-user-causes).

## select

`handle.select(f, equals?)` is an accessor of `f(state)` that notifies only when its value changes
(`Equal.equals` by default, so equal data is equal). Changing `step` does not rerun what reads `count`:

```ts snippets/state.test.ts
handle.send.SetStep({ step: 5 }) // count is still 0
handle.send.Increment()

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
  on: (fields) => ({
    Toggle: fields({ id: Schema.Number }, (list, { id }) =>
      list.map((todo) =>
        todo.id === id ? { ...todo, done: !todo.done } : todo,
      ),
    ),
    Add: fields({ todo: Todo }, (list, { todo }) => [todo, ...list]),
  }),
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
              onClick: () => list.send.Toggle({ id: todo.id }),
            },
            todo.title,
          ),
      }),
    )
  }),
)
```

`Toggle` builds a whole new list, and only the binding that read the toggled row's `done` runs again:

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
list.send.Toggle({ id: 1 })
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

handle.send.Increment()
dispose()
handle.send.Increment()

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
