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
their children, and `render` requires the services and takes only `E = never`. JSX has one element type, so JSX children must need no service:
build a component that needs one with `h`, or give it the service as a prop.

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
`recover` (with a member as the fallback) or `provideService` first.

In JSX, a member is not a tag (`<Avatar />` is an error): pass it as an expression,
`<AvatarGroup>{Avatar({ name: "Ada" })}</AvatarGroup>`. The rest is checked as with `h`: a member in a JSX
element and a JSX element or text inside the group are type errors.

## Show and For

```ts snippets/views.test.ts
    Show({
      when: () => todos().length > 0,
      fallback: h.p("nothing to do"),
      children: h.ul(
        For({
          each: todos,
          key: (todo) => todo.id,
          children: (todo) => h.li(todo.title),
        }),
      ),
    }),
```

`todos` is a projection of a value machine's list (`list.project((state) => state.value)`). `For` keeps each
row's nodes and owner while its key stays in the list, and moves only the rows that changed position.
