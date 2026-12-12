# Effects

Views read state synchronously. Everything async is an Effect, owned by a machine state or by the component
that started it, and interrupted when that state is left or the component is removed. A component's body may itself be an Effect: it reads services with `yield*`,
and those services become part of the view's type, `View<Tag, E, R>`. `render` requires them, so a missing
service is a type error, not a runtime one. Its typed errors become the view's `E`, and `render` takes only
views whose `E` is `never`: a failure nothing handles is a type error too (see `recover` below).

```ts snippets/effects.test.ts
const Greeting = component(() =>
  Effect.gen(function* () {
    const greeter = yield* Greeter
    const form = yield* useMachine(greeting)
    const name = form.select((state) => state.name)
    const reply = yield* resource(name, greeter.greet)
    yield* Effect.forkScoped(Effect.logInfo("Greeting mounted"))
```

|                              | Use it for                                      | When it stops                                                               |
| ---------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- |
| `yield* resource(key, load)` | data that depends on accessors                  | a new key interrupts the old load; the old value stays with `waiting: true` |
| a state's `.task`            | work the user causes: a save, a submit          | its state is left (the machine stops with the component)                    |
| `yield* Effect.forkScoped`   | anything else: logging, polling, a subscription | the component is removed (its Scope closes)                                 |
| `yield* Tag`                 | a service, used in handlers or passed down      | —                                                                           |

The body runs synchronously when the view is built: it must not wait. Load data with `resource`.

Values are `AsyncResult`s from `effect/reactivity`:

```ts snippets/effects.test.ts
    return h.div(
      h.p(() => AsyncResult.getOrElse(reply(), () => "loading…")),
```

## Work the user causes

A click sends an event; the machine enters a state whose `.task` does the work and sends the result as
another event. The task's services join the machine's, and so the component's:

```ts snippets/effects.test.ts
const greeting = Machine.make({
  state: GreetingState,
  event: GreetingEvent,
  initial: GreetingState.Editing({ name: "ada", saved: "save" }),
})
  .on(GreetingState.Editing, GreetingEvent.Rename, ({ state, event }) =>
    GreetingState.Editing.with(state, { name: event.name }),
  )
  .on(GreetingState.Editing, GreetingEvent.Save, ({ state }) =>
    GreetingState.Saving({ name: state.name, saved: state.saved }),
  )
  // Interrupted if Saving is left; Saving has no Save: a second click is ignored.
  .task(
    GreetingState.Saving,
    ({ state }) => Greeter.use((greeter) => greeter.greet(`${state.name}!`)),
    { onSuccess: (saved) => GreetingEvent.Saved({ saved }) },
  )
  .on(GreetingState.Saving, GreetingEvent.Saved, ({ state, event }) =>
    GreetingState.Editing({ name: state.name, saved: event.saved }),
  )
```

What would be flags elsewhere are states: "pending" is `form.matches("Saving")`, and a double click does
nothing because `Saving` has no `Save` transition. A failure is an event too (`onFailure`), and an item shown
before its write finishes is machine state that the failure event's transition drops.

Rendering is an Effect too. `render` requires the services of every component below, provides them to their
bodies, and disposes the view when the Scope closes. Each component's Scope is a child of its parent
component's, and the top one of `render`'s: removing a component closes its Scope without making the UI wait,
while closing `render`'s Scope waits until every finalizer and fiber below it (`resource`,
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

A handler (`onClick`, `onSubmit`, …) sends an event. It may be a function, an Effect, or a function returning
an Effect. The Effect runs in the component's Scope, so removing the component interrupts it. A `click` or
`submit` that arrives while the previous run of the same handler on that element still goes on is ignored. A
handler Effect can neither fail nor need a service: handle its errors, and read services in the body.

```ts snippets/effects.test.ts
const Clicks = component(() =>
  Effect.gen(function* () {
    const clicks = yield* useMachine(counter)
    return h.button(
      {
        onClick: Effect.sleep(10).pipe(
          Effect.andThen(Effect.sync(() => clicks.send(CounterEvent.Increment))),
        ),
      },
      () => `saved ${clicks.state().count}`,
    )
  }),
)
```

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
With no boundary it renders nothing and the failure is logged as `[SIGIL_COMPONENT_FAILED]` with `in: component "Name"`, named after
the function given to `component`. A route's `errorComponent` is the boundary of its page.

```ts snippets/effects.test.ts
provideService(h.div(Broken()), ErrorBoundary, ({ cause, component }) =>
  h.p(`${component} failed: ${Cause.squash(cause)}`),
)
```
