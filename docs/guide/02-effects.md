# Effects

Views read state synchronously. Everything async is an Effect, owned by a machine state or by the component
that started it. It is interrupted when that state is left or the component is removed. A component's body
may itself be an Effect: it reads services with `yield*`, and those services become part of the view's type,
`View<Tag, E, R>`. `render` requires them, so a missing service is a type error, not a runtime one. The body's
typed errors become the view's `E`, and `render` takes only views whose `E` is `never`: a failure nothing
handles is a type error too (see `recover` below).

```ts snippets/effects.test.ts
// Data a component shows: cached by argument, shared by its readers.
const greeting = Query.make({
  name: "greeting",
  arg: Schema.String,
  lookup: (name: string) => Greeter.use((greeter) => greeter.greet(name)),
})
```

```ts snippets/effects.test.ts
const Greeting = component(() =>
  Effect.gen(function* () {
    const form = yield* useMachine(nameForm)
    const reply = yield* greeting.use(form.value)
    yield* Effect.forkScoped(Effect.logInfo("Greeting mounted"))
```

|                            | Use it for                                      | When it stops                                                                                               |
| -------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `yield* query.use(arg)`    | data that depends on accessors                  | its last reader leaves; a new argument keeps the old value shown with `waiting: true` until its own settles |
| a state's `.task`          | work the user causes: a save, a submit          | its state is left (the machine stops with the component)                                                    |
| `yield* Effect.forkScoped` | anything else: logging, polling, a subscription | the component is removed (its Scope closes)                                                                 |
| `yield* Tag`               | a service, used in handlers or passed down      | —                                                                                                           |

The body runs synchronously when the view is built: it must not wait. Load data with a query, the one way to
load data in a component: its results are cached by the argument's Schema encoding, so rows that ask for the
same note share one lookup, and a loader that calls `query.get(arg)` fills the same cache. A query needs
`QueryClient.layer` ([Router](06-router.md) has the rest).

Values are `AsyncResult`s from `effect/reactivity`:

```ts snippets/effects.test.ts
    return h.div(
      h.p(() => AsyncResult.getOrElse(reply(), () => "loading…")),
```

## Work the user causes

A click sends an event. The machine enters a state whose `.task` does the work and sends the result as another
event. A `valueMachine` with a `task` is that machine for one value and the work that submits it; the services
of `task.run` join the machine's, and so the component's:

```ts snippets/effects.test.ts
// Removing the component interrupts the run; a click while it runs is ignored.
const nameForm = valueMachine({
  name: "nameForm",
  schema: Schema.String,
  initial: "ada",
  events: { Rename: { name: Schema.String } },
  on: { Rename: (_, { name }) => name },
  task: {
    input: Schema.Struct({ mark: Schema.String }), // read at the click
    success: Schema.String,
    run: ({ value, input }) =>
      Greeter.use((greeter) => greeter.greet(value + input.mark)),
  },
})
```

```ts snippets/effects.test.ts
      h.button(
        { onClick: (event) => form.run({ mark: event.shiftKey ? "!!" : "!" }) },
        () => (form.running() ? "saving…" : (form.result() ?? "save")),
      )
```

`form.run({ mark })` takes the task's `input`, read at the click (here the mark, from the click event); the
value is the machine's. What would be flags elsewhere are states: "pending" is `form.running()` (the state is `Running`),
and a double click does nothing because `run` is ignored while `Running`. A failure is a state too (`Failed`, with `error`). When the
states carry different data, write the statechart with `Machine.make`: a state's `.task` with `onSuccess` and `onFailure` events
([Machines](05-machines.md)). An item shown before its write finishes is state of that machine, which the
failure event's transition drops.

Rendering is an Effect too. `render` requires the services of every component below, provides them to their
bodies, and disposes the view when the Scope closes. Each component's Scope is a child of its parent
component's, and the top one of `render`'s: removing a component closes its Scope without making the UI wait,
while closing `render`'s Scope waits until every finalizer and fiber below it (queries,
`Effect.forkScoped`, machines and their state work) has stopped:

```ts snippets/effects.test.ts
yield* render(Greeting(), container)
```

`renderUnsafe` takes only views that need no service; giving it `Greeting()` is a type error.

## Services for a subtree

`provideService(view, Tag, service)` gives a service to the components inside `view`, and removes it from the
view's `R`. It is the only way to pass a value down without props:

```ts snippets/effects.test.ts
h.main(provideService(h.div(Badge()), Theme, { name: "dark" }))
```

## Event handlers

A handler (`onClick`, `onSubmit`, …) is a plain function: it sends an event, and returns nothing.

```ts snippets/effects.test.ts
const Clicks = component(() =>
  Effect.gen(function* () {
    const clicks = yield* useMachine(counter)
    return h.button(
      { onClick: () => clicks.send.Increment() },
      () => `clicked ${clicks.value()}`,
    )
  }),
)
```

A handler is never an Effect: `onClick: save`, or `onClick: () => save`, is a type error, because the Effect
would run outside any state, with a pending flag no machine, log or test sees. The work goes in the `.task` of
the state the event leads to (above). An Effect that is not app state, such as a navigation or a replay step,
runs with a runner the body takes from Effect: `const run = yield* FiberSet.makeRuntime()`, then
`onClick: () => void run(router.navigate(homeRoute))`; its fibers stop with the component.

## Typed failures

A body that fails with a typed error carries it in the view's `E`; `h`, `For` and `Show` collect it from their
children (`ErrorsOf`). `recover(view, (error) => fallback)` handles it: when a body inside `view` fails with an
error, the whole of `view` is replaced by the fallback, and the error leaves `E`. Its siblings render as usual.
JSX accepts only children whose `E` is `never`, so recover with `h`.

```ts snippets/effects.test.ts
const Profile = component((props: { readonly name: string }) =>
  props.name === "ada"
    ? Effect.succeed(h.p("Ada Lovelace"))
    : Effect.fail(new NoProfile({ user: props.name })),
)
```

```ts snippets/effects.test.ts
        recover(Profile({ name: "bob" }), (error) =>
          h.p(`no profile for ${error.user}`),
        ),
```

## When a body fails

A body runs to an `Exit`. A typed failure goes to the nearest `recover`. When it dies (a defect, or an Effect
that waits, which a body must not), the component renders what the nearest `ErrorBoundary` returns for its
`Cause`, and its siblings render as usual.
With no boundary it renders nothing and the failure is logged as `[SIGIL_COMPONENT_FAILED]` with
`in: component Name (file.ts:12)`: the component's declared `tag`, else its function's name, then where
`component` was called; an arrow is named by that place alone (`in: component App.ts:12`). The fallback gets `{ cause, reset }`; `reset` builds the view again. The
root route's `errorComponent` is the routed app's boundary and gets the same props (its `reset` reruns the
navigation); a page's typed failures go to its `error` ([Router](06-router.md#failures)).

```ts snippets/effects.test.ts
ErrorBoundary(h.div(Broken()), ({ cause, reset }) =>
  h.button({ onClick: reset }, `failed: ${Cause.squash(cause)}, retry`),
)
```
