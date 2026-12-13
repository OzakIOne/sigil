# Testing

A **scene** (`sigil/test`) runs the app in happy-dom the way a user drives it: it clicks, types and presses keys
on elements found by role and name, and checks what the page shows. Each step **settles** first and after it
acts, so a test never waits by hand, and time is the `TestClock`'s, so a 5-second loader takes no real time.

## A scene

`Scene.make(view, { url, layers })` renders the view in the test's Scope. The scene provides an in-memory
`History` at `url`, an `EventLog` and a `Reactivity`; `layers` are the app's services, each built on top of
those and of the layers before it, so a missing one is a type error.

```ts snippets/testing.test.ts
it.effect("a user adds a todo", () =>
  Effect.gen(function* () {
    const scene = yield* Scene.make(RouterView(), {
      url: "/",
      layers: [Todos.layer, Router.layer({ root: rootRoute, pages })],
    })
    yield* scene.expect(role("listitem")).toHaveText("Write the guide")
    yield* scene.type(label("Title"), "Test it")
    yield* scene.click(role("button", { name: "Add" }))
    yield* scene.expect(text(/^Added/)).toHaveText("Added Test it")
  }).pipe(Effect.scoped),
)
```

The list's loader sleeps 300 ms and the add takes a second; the test needs no sleep and runs in a few
milliseconds. A scene needs the `TestClock`: run it with `it.effect`. `Scene.make` also takes a Layer that
renders the app itself (an app's `Layer.effectDiscard(render(…))`); its locators then search the whole body.

## Locators

A **locator** finds elements as a user does, and a step or an assertion needs it to match exactly one:

- `role("button", { name: "Add" })`: the ARIA role (explicit, or the element's implicit one, as HTML-AAM
  maps it: an `<output>` is a `status`, a `<header>` a `banner` and a `<footer>` a `contentinfo` only outside
  `<article>`, `<aside>`, `<nav>`, `<section>` and `<main>`) and the accessible name (`aria-labelledby`,
  `aria-label`, its `<label>`, then its text for roles named by their content: buttons, links, headings,
  tabs, list items, cells; else `title`). A `status` is named by its label, not by what it shows.
  `role("heading", { level: 2 })` matches `<h2>` and `aria-level="2"`;
- `label("Title")`: a form control by its `<label>`, `aria-label` or `aria-labelledby`;
- `text("Pick a note.")` or `text(/^Added/)`: the innermost element whose shown text matches.

Text is read as `innerText` reads it: a block-like element (a `<div>`, a `<p>`, a flex box) and a `<br>` are
apart from their neighbours, inline ones are joined, so `<span>99</span><div>Sigil ships</div>` reads
`"99 Sigil ships"`, not `"99Sigil ships"`. A string matches exactly (whitespace normalized); a RegExp is tested. Hidden elements (`hidden`, `aria-hidden`,
`display: none`) are not matched, unless `{ hidden: true }`. `role("listitem").in(role("complementary"))`
searches inside the one element the scope matches. When a locator matches nothing, the failure lists what the
page shows; when it matches several, it lists them.

## Steps

`click`, `dblclick` (two clicks, then `dblclick`), `hover` (the pointer enters the element and its ancestors and
leaves the one hovered before: `pointerenter`, `mouseenter`, `…leave`, then `mousemove`), `type` (replaces the
field's value, one key and `input` event per character), `upload(locator, files)` (picks `File`s in an
`<input type="file">`, then `input` and `change`; several need `multiple`), `press(key, locator?)`
(`"Enter"`, `"Escape"`, `"ArrowLeft"`, `"Shift+Tab"`; Enter and Space activate a button, Tab moves the focus,
unless a listener prevents it), `select(locator, option)` and `navigate(href)`. Each one is an Effect that
**settles** before and after: it runs what is scheduled; while a navigation, a background reload, a
`resource`, a query lookup or a machine's task is still busy, it moves the `TestClock` to the next timer. A
click on a disabled element fails. `scene.advance(duration)` runs
timers nothing waits for, such as a dialog that closes itself.

To look at the page while a task runs, name the machine in the step: settling lets its task run, until it ends
or `scene.settle` waits for everything.

```ts snippets/testing.test.ts
    yield* scene.click(role("button", { name: "Add" }), {
      running: ["add-todo"],
    })
    yield* scene.expect(role("button", { name: "Adding…" })).toBeDisabled
    yield* scene.settle
    yield* scene.expect(role("button", { name: "Add" })).toBeEnabled
```

To look at the page while a navigation loads, `{ until: "pending" }` stops the step once only timers are
left: the `TestClock` stands still, for the next assertions too, until `scene.settle` (`scene.advance` still
moves it by what it is asked).

```ts snippets/testing.test.ts
    yield* scene.navigate("/", { until: "pending" })
    yield* scene.expect(text("About these todos")).toBeVisible
    yield* scene.settle
    yield* scene.expect(text("About these todos")).toBeAbsent
    yield* scene.expect(role("listitem")).toHaveText("Write the guide")
```

A step returns what it did: `writes` (the DOM mutation records it caused), `computations` (runs of computeds
and watchers; each DOM binding is one) and `defaultPrevented` (a listener cancelled the click or the key, such
as a `HostEffects.keys` handler that returns `true`). Bound them to keep an update fine-grained:

```ts snippets/testing.test.ts
    const step = yield* scene.type(label("Title"), "a")
    // The field's value is a property: the DOM tree does not change.
    expect(step.writes).toBe(0)
    // A budget: the form's bindings rerun, not the list or the page.
    expect(step.computations).toBeLessThanOrEqual(4)
```

`scene.run(effect)` runs an Effect with the app's services (a `Replay`, a WebMCP tool call) and settles until it
ends.

## Assertions

`scene.expect(locator)` has `toHaveText`, `toHaveTexts` (every match, in order), `toBeVisible`, `toBeHidden`,
`toBeAbsent`, `toBeDisabled`, `toBeEnabled`, `toHaveValue`, `toBeFocused` and `toHaveAttribute`. `toBeHidden`
needs an element that is in the page and not shown (`hidden`, `display: none`, a closed dialog); it fails when
nothing matches, so a test that hides an element does not pass because the element is gone. `toBeAbsent` needs
no match at all, shown or hidden. `scene.expectUrl(href)`
checks the URL, and `scene.expectLog(kind, { name, detail })` returns the last event log entry that matches, such
as a machine's transition. Each settles first.

## Failures

A step fails on what the app did wrong while it ran: a defect in any fiber, a typed failure in a fiber whose
parent is gone (a component's `Effect.forkScoped`), an error-level log (every `SIGIL_*` error report, such as
`SIGIL_COMPONENT_FAILED` or `SIGIL_NAVIGATION_FAILED`), a machine transition that failed, or a listener that
threw. A failure the test expects goes through `expectFailure`, which also fails when it does not happen:

```ts snippets/testing.test.ts
    const scene = yield* Scene.make(Broken())
    const error = yield* Effect.flip(scene.click(role("button")))
    expect(error.message).toContain("boom")
    yield* scene.click(role("button")).pipe(scene.expectFailure("boom"))
```

## Server rendering

`renderPage` from `sigil/server` waits for loaders, and under the `TestClock` nothing moves time: it would
never end. `Scene.renderPage(href, { root, pages }, { layers })` renders as the server would, moving the
clock while the render waits on a timer; `layers` are the server's services, built on a `Reactivity`.

```ts snippets/testing.test.ts
    const page = yield* Scene.renderPage(
      "/",
      { root: rootRoute, pages },
      { layers: [Todos.layer] },
    )
    expect(page.status).toBe(200)
    expect(page.html).toContain("<li>Write the guide</li>")
```

## Property checks

`check(machine, invariant)` generates sequences of events from the machine's event Schema (Effect's
`Arbitrary`), runs each through its transitions and checks the invariant in every state reached. A sequence
that breaks it is shrunk to a short one (one event rather than forty) and reported with a replay token.
State work does not run: it checks transitions, as `simulate` does.

```ts snippets/testing.test.ts
it.effect("the stock never goes below zero", () =>
  check(stock, (state) => state.value >= 0, { runs: 200 }),
)
```

## When settling fails

Settling fails when work never ends: with nothing scheduled, after `timeout` (2 s of real time) it names
what is still busy; with timers, after an hour of `TestClock` time.
