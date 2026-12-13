import { it } from "@effect/vitest"
import { Cause, Context, Data, Effect, Layer, Schema } from "effect"
import { AsyncResult, Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { h, render } from "sigil/dom"
import { ErrorBoundary, component, provideService, recover } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { Query, QueryClient } from "sigil/query"

class Greeter extends Context.Service<
  Greeter,
  { readonly greet: (name: string) => Effect.Effect<string> }
>()("docs/Greeter") {
  static readonly layer = Layer.succeed(Greeter, {
    greet: (name) => Effect.succeed(`hello ${name}`).pipe(Effect.delay(10)),
  })
}

// Data a component shows: cached by argument, shared by its readers.
const greeting = Query.make({
  name: "greeting",
  arg: Schema.String,
  lookup: (name: string) => Greeter.use((greeter) => greeter.greet(name)),
})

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

const Greeting = component(() =>
  Effect.gen(function* () {
    const form = yield* useMachine(nameForm)
    const reply = yield* greeting.use(form.value)
    yield* Effect.forkScoped(Effect.logInfo("Greeting mounted"))
    return h.div(
      h.p(() => AsyncResult.getOrElse(reply(), () => "loading…")),
      h.input({
        onInput: (event) =>
          form.send.Rename({ name: event.currentTarget.value }),
      }),
      h.button(
        { onClick: (event) => form.run({ mark: event.shiftKey ? "!!" : "!" }) },
        () => (form.running() ? "saving…" : (form.result() ?? "save")),
      ),
    )
  }),
)

it.live(
  "queries, machine tasks and scoped fibers run with the app's services",
  () =>
    Effect.gen(function* () {
      const container = document.createElement("div")
      yield* render(Greeting(), container)

      expect(container.textContent).toBe("loading…save")
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello adasave")

      const button = container.querySelector("button")!
      button.click()
      button.click() // ignored while Running
      expect(container.textContent).toBe("hello adasaving…")
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello adahello ada!")

      const input = container.querySelector("input")!
      input.value = "linus"
      input.dispatchEvent(new globalThis.Event("input"))
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello linussave") // an edit after Done goes back to Idle
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(Greeter.layer, QueryClient.layer).pipe(
          Layer.provideMerge(Reactivity.layer),
        ),
      ),
    ),
)

class Theme extends Context.Service<Theme, { readonly name: string }>()(
  "docs/Theme",
) {}

const Badge = component(() =>
  Effect.gen(function* () {
    const theme = yield* Theme
    return h.span(theme.name)
  }),
)

it.live("a view provides a service to the components inside it", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(
      h.main(provideService(h.div(Badge()), Theme, { name: "dark" })),
      container,
    )
    expect(container.textContent).toBe("dark")
  }).pipe(Effect.scoped),
)

const Broken = component(function Broken() {
  return Effect.die("no data")
})

it.live("a failing body renders the nearest ErrorBoundary", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(
      ErrorBoundary(h.div(Broken()), ({ cause, reset }) =>
        h.button({ onClick: reset }, `failed: ${Cause.squash(cause)}, retry`),
      ),
      container,
    )
    expect(container.textContent).toBe("failed: no data, retry")
  }).pipe(Effect.scoped),
)

class NoProfile extends Data.TaggedError("NoProfile")<{
  readonly user: string
}> {}

const Profile = component((props: { readonly name: string }) =>
  props.name === "ada"
    ? Effect.succeed(h.p("Ada Lovelace"))
    : Effect.fail(new NoProfile({ user: props.name })),
)

it.live("recover renders a fallback for a typed failure", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(
      h.main(
        recover(Profile({ name: "bob" }), (error) =>
          h.p(`no profile for ${error.user}`),
        ),
        h.p("footer"),
      ),
      container,
    )
    expect(container.textContent).toBe("no profile for bobfooter")
  }).pipe(Effect.scoped),
)

const counter = valueMachine({
  name: "counter",
  schema: Schema.Number,
  initial: 0,
  events: { Increment: {} },
  on: { Increment: (count) => count + 1 },
})

const Clicks = component(() =>
  Effect.gen(function* () {
    const clicks = yield* useMachine(counter)
    return h.button(
      { onClick: () => clicks.send.Increment() },
      () => `clicked ${clicks.value()}`,
    )
  }),
)

it.effect("a handler sends an event", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Clicks(), container)
    container.querySelector("button")!.click()
    container.querySelector("button")!.click()
    expect(container.textContent).toBe("clicked 2")
  }).pipe(Effect.scoped),
)
