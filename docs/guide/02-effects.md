# Effects

The signal graph is synchronous. Everything async is an Effect, tied to the component that started it and
interrupted when it is removed. A component's body may itself be an Effect: it reads services with `yield*`,
and those services become part of the view's type, `View<Tag, R>`. `render` requires them, so a missing
service is a type error, not a runtime one.

```ts snippets/effects.test.ts
const Greeting = component((props: { readonly name: Accessor<string> }) =>
  Effect.gen(function* () {
    const greeter = yield* Greeter
    const greeting = yield* resource(props.name, greeter.greet)
    const save = yield* action((name: string) => greeter.greet(`${name}!`))
    yield* Effect.forkScoped(Effect.logInfo("Greeting mounted"))
```

|                              | Use it for                                      | When it stops                                                                                      |
| ---------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `yield* resource(key, load)` | data that depends on signals                    | a new key interrupts the old load; the old value stays with `waiting: true`                        |
| `yield* action(fn)`          | something the user triggers                     | a new `run` waits for the previous one (`mode: "switch"` interrupts it); `pending()` while running |
| `yield* Effect.forkScoped`   | anything else: logging, polling, a subscription | the component is removed (its Scope closes)                                                        |
| `yield* Tag`                 | a service, used in handlers or passed down      | —                                                                                                  |

The body runs synchronously when the view is built: it must not wait. Load data with `resource`.

Values are `AsyncResult`s from `effect/reactivity`:

```ts snippets/effects.test.ts
    return h.div(
      h.p(() => AsyncResult.getOrElse(greeting(), () => "loading…")),
```

Rendering is an Effect too. `render` requires the services of every component below, provides them to their
bodies, and disposes the view when the Scope closes. Each component's Scope is a child of its parent
component's, and the top one of `render`'s: removing a component closes its Scope without making the UI wait,
while closing `render`'s Scope waits until every finalizer and fiber below it (`resource`, `action`,
`Effect.forkScoped`, machines) has stopped:

```ts snippets/effects.test.ts
yield* render(Greeting({ name }), container)
```

`renderUnsafe` takes only views that need no service; giving it `Greeting()` is a type error.

## Services for a subtree

`provideService(view, Tag, service)` gives a service to the components inside `view`, and removes it from the
view's `R`. It is the only way to pass a value down without props:

```ts snippets/effects.test.ts
h.main(provideService(h.div(Badge()), Theme, { name: "dark" }))
```

## When a body fails

A body runs to an `Exit`. When it fails (a defect, or an Effect that waits, which a body must not), the
component renders what the nearest `ErrorBoundary` returns for its `Cause`, and its siblings render as usual.
With no boundary it renders nothing and the failure is logged as `sigil: component "Name" failed`, named after
the function given to `component`. A route's `errorComponent` is the boundary of its page.

```ts snippets/effects.test.ts
provideService(h.div(Broken()), ErrorBoundary, ({ cause, component }) =>
  h.p(`${component} failed: ${Cause.squash(cause)}`),
)
```
