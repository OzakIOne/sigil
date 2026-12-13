# State

App state lives in **machines**. A machine holds its state as Schema data. An **event** changes it through a
**transition**, and nothing else does. A view reads the state through the machine's **handle**: `select` for a
few values, `project` for big state such as lists.

There are two ways to write a machine. When the component holds one value, with or without the work that
submits it, use `valueMachine` from `sigil/machine`. When its states carry different data (a dialog, a wizard,
a connection that retries), write the statechart with `Machine.make` (see [Machines](05-machines.md)). Both
come from `sigil/machine`, are run by `useMachine`, and have a `name`: the event log, the replay, element ids
and WebMCP tools name their actors by it.

## A value machine

`valueMachine` holds one value and the events that change it. `schema` is the value's Schema and `initial` its
first value. `events` lists each event with its fields' Schemas (`{}` for an event without fields). `on` says
how each event changes the value, purely: `(value, fields) => next`. It names exactly the declared events: a
missing or an extra one is a type error.

```ts snippets/state.test.ts
const counter = valueMachine({
  name: "counter",
  schema: Schema.Struct({ count: Schema.Number, step: Schema.Number }),
  initial: { count: 0, step: 1 },
  events: { Increment: {}, SetStep: { step: Schema.Number } },
  on: {
    Increment: (value) => ({ ...value, count: value.count + value.step }),
    SetStep: (value, { step }) => ({ ...value, step }),
  },
})
```

The handle has one **sender** per event, typed by its fields: `handle.send.Increment()`,
`handle.send.SetStep({ step })`. Its one state is `{ _tag: "Idle", value }`, and `handle.value` is an accessor
of the value. `initial` may also be a function of the `useMachine` input.

```ts snippets/state.test.ts
const Counter = component(() =>
  Effect.gen(function* () {
    const handle = yield* useMachine(counter)
    const count = handle.select((value) => value.count)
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

Give `valueMachine` a `task` and it also runs one piece of work on the value, such as a form's field and its
submit. `task.run({ value, input })` is the work. `handle.run()` goes from `Idle` to `Running`, where it runs
on the current value. It ends in `Done`
(with `result`) or `Failed` (with `error`); every state keeps `value`. While `Running`, events and `run` are
ignored: the field is locked and a double click submits once. After `Done` or `Failed`, an event goes back to
`Idle`, and so does `handle.reset()`. Removing the component interrupts the work. `handle.running`,
`handle.result` and `handle.error` are accessors.

```ts snippets/state.test.ts
const titleForm = valueMachine({
  name: "titleForm",
  schema: Schema.String,
  initial: "",
  events: { Typed: { title: Schema.String } },
  on: { Typed: (_, { title }) => title },
  task: {
    success: Schema.Number,
    run: ({ value }) => Effect.succeed(value.length).pipe(Effect.delay(10)),
  },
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

`task.success` and `task.error` are the Schemas of what `run` returns and fails with (`Unknown` by default);
give them when the state must be encoded, for server rendering. When the work also needs something read at the
click, such as where to go next, `task.input` is its Schema and `handle.run(input)` passes it as `input`. Make
it a struct, so the call names what it passes: `input: Schema.Struct({ redirectUri: Schema.String })`, then
`handle.run({ redirectUri })`. Any event name is free; the machine's own events start with `$` and get no
sender. The services `task.run` needs become the component's. See [Effects](02-effects.md#work-the-user-causes).

## select

`handle.select(f, equals?)` is an accessor of `f(state)` that notifies only when its value changes
(`Equal.equals` by default, so equal data is equal). A value machine's `select` and `project` read its value,
not the state around it. Changing `step` does not rerun what reads `count`:

```ts snippets/state.test.ts
handle.send.SetStep({ step: 5 }) // count is still 0
handle.send.Increment()

expect(seen).toEqual([0, 5])
```

## Derived values

A value derived from the state is a `select` of it: an accessor notified only when the answer changes. Declare
it where the view needs it.

```ts snippets/state.test.ts
const nameField = valueMachine({
  name: "nameField",
  schema: Schema.String,
  initial: "",
  events: { Typed: { name: Schema.String } },
  on: { Typed: (_, { name }) => name },
})

const NameField = component(() =>
  Effect.gen(function* () {
    const field = yield* useMachine(nameField)
    // Derived from the value: notified only when the answer changes.
    const canSubmit = field.select((name) => name.trim().length > 0)
    return h.form(
      h.input({
        value: field.value,
        onInput: (event) =>
          field.send.Typed({ name: (event.target as HTMLInputElement).value }),
      }),
      h.button({ disabled: () => !canSubmit() }, "Save"),
    )
  }),
)
```

## project

`handle.project(f?, { key })` is a **projection** of `f(state)` (the whole state by default): a read-only tree.
Reading a property subscribes to that property alone. Arrays are matched by `key`, an item's `id` by default, so
a row keeps its projection and `For` keeps its nodes while it stays in the list: `For` keys by identity, and a
projected row is the same object while its `id` stays, so a `For` over a projection needs no `key`.

```ts snippets/state.test.ts
const todos = valueMachine({
  name: "todos",
  schema: Schema.Array(Todo),
  initial: [
    { id: 1, title: "write", done: false },
    { id: 2, title: "ship", done: false },
  ],
  events: { Toggle: { id: Schema.Number }, Add: { todo: Todo } },
  on: {
    Toggle: (list, { id }) =>
      list.map((todo) =>
        todo.id === id ? { ...todo, done: !todo.done } : todo,
      ),
    Add: (list, { todo }) => [todo, ...list],
  },
})
```

```ts snippets/state.test.ts
const TodoList = component(() =>
  Effect.gen(function* () {
    const list = yield* useMachine(todos)
    const items = list.project()
    return h.ul(
      For({
        each: items,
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
const count = handle.select((value) => value.count)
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
const isSelected = selector(handle.select((value) => value.count))
```

The other inputs come from outside the app and are read-only too: `query.use` (data that depends on
accessors), loader data (`match.data()`), `fromStream` (streams). Messages from a server go into a machine through a
[port](10-ports.md). The owner tree itself (`owner`, `getOwner`, `runWithOwner`) is for hosts and adapters, in
`sigil/host`.

## Passing values down

A value that everything below needs is an Effect service, given to a subtree with `provideService` (see
[Effects](02-effects.md#services-for-a-subtree)). A child that shows a machine's state receives the accessor
from `select` or `project` as a prop.
