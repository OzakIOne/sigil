# Views

The default syntax is the `h` builder: one typed function per HTML element. A function prop or a function
child is reactive and updates one attribute or one text node.

```ts snippets/views.test.ts
    const count = handle.value
    return h.button(
      {
        class: () => (count() > 2 ? "hot" : "cold"),
        onClick: () => handle.send.Increment(),
      },
      "clicked ",
      count,
      " times",
    )
```

`count` is an accessor of a value machine's state (see [State](01-state.md)). Write `count` or
`() => count() * 2`. `count()` reads once.

## Typed children

Each view carries its root tag, and the builder knows the HTML **content model**. JSX cannot express this:
every JSX expression has the one type `JSX.Element`.

```ts snippets/views.test.ts
const Item = component((props: { readonly label: string }) => h.li(props.label))

const list: View<"ul"> = h.ul(Item({ label: "a" }), h.li("b"))
// @ts-expect-error a list holds only `li`
h.ul(h.div("c"))
// @ts-expect-error `input` has no children
h.input({ type: "text" }, "d")
```

A **component** runs when its view is built, under the owner that inserts it, with the services of its subtree. It keeps
the tag of what it returns, so `Item` fits in a `ul`. A component without props is called with no argument:
`Outlet()`.

A view's type is `View<Tag, E, R>`, in `Effect<A, E, R>` order: `E` is the typed errors its components can
fail with, `R` the Effect services they need. A component whose body is an Effect (see
[Effects](02-effects.md)) adds the services it yields and its errors; `h`, `For` and `Show` collect those of
their children, and `render` requires the services and takes only `E = never`. JSX has one element type, so JSX tags must need no service:
build a component that needs one with `h`, pass it as an expression to the parent that provides it (see
[Context](#context)), or give it the value as a prop.

## Compound components

A component can declare its own tag, and the parent it belongs to. Its view is then a **member**: it fits only
in the children of that parent, never in an element, a page or a renderer. This catches React's compound
component mistakes (a `Tab` outside its `TabList`) at compile time:

```ts snippets/views.test.ts
const Avatar = component(
  { tag: "Avatar", inside: "AvatarGroup" },
  (props: { readonly name: string }) => h.span(props.name),
)

const AvatarGroup = component(
  { tag: "AvatarGroup" },
  (props: { readonly children: Members<"AvatarGroup"> }) =>
    h.div({ class: "avatars" }, members("AvatarGroup", props.children)),
)
```

```ts snippets/views.test.ts
    const group = AvatarGroup({
      children: [Avatar({ name: "Ada" }), Avatar({ name: "Bo" })],
    })
    // @ts-expect-error an `AvatarGroup` holds only its `Avatar`s
    AvatarGroup({ children: h.div("Ada") })
    // @ts-expect-error an `Avatar` fits only inside an `AvatarGroup`
    h.div(Avatar({ name: "Ada" }))
```

`Avatar`'s view is a `View<Inside<"AvatarGroup", "Avatar">>`, and `Members<"AvatarGroup">` is the content that
holds them. tsc names the mistake: an `Avatar` in a `div` is "`Inside<"AvatarGroup", "Avatar">` is not
assignable to type `string`", a `div` in the group is "not assignable to type `Members<"AvatarGroup">`". The
parent's body places its members with `members("AvatarGroup", props.children)`. `For`, `Show`, accessors,
arrays, `recover` and `provideService` keep the tag, so a list of `Avatar`s is still members. A parent can
narrow by name (`Members<"Tabs", "TabList">`). By default members cannot fail and need no service: wrap one in
`recover` (with a member as the fallback) or `provideService` first, or let the parent provide it (next section).

In JSX, a member is not a tag (`<Avatar />` is an error): pass it as an expression,
`<AvatarGroup>{Avatar({ name: "Ada" })}</AvatarGroup>`. The rest is checked as with `h`: a member in a JSX
element and a JSX element or text inside the group are type errors.

## Context

React's context is a service here: a parent gives its members a value (its size, its machine's state) by
providing a service, and a member reads it with `yield*`. Reading it is a compile-time guarantee, not a runtime
throw: a member that reads a service compiles only inside a parent that provides it.

```ts snippets/views.test.ts
class TabsContext extends Context.Service<
  TabsContext,
  {
    readonly selected: () => string
    readonly select: (value: string) => void
  }
>()("app/TabsContext") {}

const Tabs = component(
  { tag: "Tabs" },
  (props: { readonly children: Members<"Tabs", "Tab", never, TabsContext> }) =>
    Effect.gen(function* () {
      const handle = yield* useMachine(selection)
      return h.div(
        { role: "tablist" },
        members(
          "Tabs",
          props.children,
          Context.make(TabsContext, {
            selected: handle.value,
            select: (value) => handle.send.Select({ value }),
          }),
        ),
      )
    }),
)

const Tab = component(
  { tag: "Tab", inside: "Tabs" },
  (props: { readonly value: string }) =>
    Effect.gen(function* () {
      const tabs = yield* TabsContext
      return h.button(
        {
          "aria-selected": () => String(tabs.selected() === props.value),
          onClick: () => tabs.select(props.value),
        },
        props.value,
      )
    }),
)
```

`Members<"Tabs", "Tab", never, TabsContext>` lets the members need `TabsContext` (the third argument is their
typed errors). `members("Tabs", props.children, Context.make(TabsContext, …))` makes `Tabs` their **provider**:
the members, and every component inside them, run with that service, and it leaves the view's `R`, so
`Tabs(…)` needs nothing above it. The service holds accessors, so members follow the parent's state.

```ts snippets/views.test.ts
  // @ts-expect-error `Plain` does not provide `TabsContext`
  Plain({ children: Tab({ value: "a" }) })
```

tsc names the service: `TabsContext | Scope` "is not assignable to type `Scope`". A parent whose `Members` lets
them need it but that does not pass it to `members` needs it itself: it is in its view's `R`, so `render`
requires it (`Effect<…, never, TabsContext>` is not assignable). Providers nest, and the nearest one wins.
A member placed through another member (a `Tab` in a `TabList` in `Tabs`) works when the middle parent lets
its members need the service too: it passes it up to the provider.

In JSX, pass the members as expressions: `<Tabs>{Tab({ value: "a" })}</Tabs>`. A component that reads a
service cannot be a JSX tag, even inside its provider: TypeScript gives every tag expression the one type
`JSX.Element`, which cannot depend on the component ("it is not possible to retrieve type information about the
element… It is a black box", [TypeScript handbook](https://www.typescriptlang.org/docs/handbook/jsx.html#the-jsx-result-type)),
so the service would leave the type unchecked. tsc refuses it: "`'TabLabel'` cannot be used as a JSX
component. Its return type `View<"b", never, TabsContext | Scope>` is not a valid JSX element".

## Show and For

```ts snippets/views.test.ts
    Show({
      when: () => todos().length > 0,
      fallback: h.p("nothing to do"),
      children: h.ul(
        For({
          each: todos,
          children: (todo) => h.li(todo.title),
        }),
      ),
    }),
```

`todos` is a projection of a value machine's list (`list.project((state) => state.value)`). `For` keeps each
row's nodes and owner while it stays in the list (a projected row keeps its identity while its `id` stays, so no
`key` is needed; give `key` to a list of plain objects that are rebuilt), and moves only the rows that changed position.

A function passed as `fallback` is an accessor, like any function child, not a lazy factory: the renderer
builds it in a reactive region, so a signal it reads reruns that whole fallback, descendants included. Pass a
built view, or keep signal reads in inner accessors or components when only part of it should update.
A row's second argument is its index as an accessor, which follows the row when the list is reordered:
``children: (todo, index) => h.li(() => `${index() + 1}. `, todo.title)``.

## Match

A machine's state is a tagged union, and a view often shows one thing per tag. `Match(handle, cases)` takes one
case per tag of the handle's state; leaving one out is a type error, so a state added later cannot show as
nothing. A case is built once each time the state enters its tag, and gets the state narrowed to that tag as an
accessor: a change within the tag (`Retrying` with the next `attempt`) reaches only what reads it.

```ts snippets/views.test.ts
        Match(connection, {
          Offline: () => "offline",
          Live: () => h.strong("live"),
          Retrying: (state) => h.span("retry ", () => `${state().attempt}`),
        })
```

## Hot updates

In `vite dev`, `sigil()` (from `@sigil/vite`) makes component edits show without a reload. A module's components
are its top-level bindings with a capitalized name (or its default export) whose value is a function, a
`component(…)` or an `Effect.fn(…)`. When such a module is edited, or a module only it imports (its machine),
Vite runs it again and every view of its components on the page is rebuilt in place: the router, the services
and the components around them are not touched, so route data and query results stay and no loader runs.

What the rebuilt components run again keeps its state. Each actor started in them starts from the state of the
actor it replaces, matched by machine name and start order, as the replay matches them. An edited machine is a
new machine: its old state is encoded with the old state Schema and decoded with the new one, and when that
fails it starts from its initial state and `SIGIL_HOT_STATE_DROPPED` is reported. Inputs, textareas and selects
keep what was typed in them, and the focused one its focus and selection.

An edit to anything else a module exports (a route, a service, a Layer, a value another module reads) goes up
to the modules that import it, and reloads the page when nothing above takes it.
