import { it } from "@effect/vitest"
import { Cause, Context, Data, Effect, Layer, Schema } from "effect"
import { Event } from "effect-machine"
import { AsyncResult } from "effect/reactivity"
import { expect } from "vitest"
import {
  ErrorBoundary,
  component,
  h,
  provideService,
  recover,
  render,
} from "sigil/dom"
import { taskMachine, useMachine, valueMachine } from "sigil/machine"
import { resource } from "sigil/signal"

class Greeter extends Context.Service<
  Greeter,
  { readonly greet: (name: string) => Effect.Effect<string> }
>()("docs/Greeter") {
  static readonly layer = Layer.succeed(Greeter, {
    greet: (name) => Effect.succeed(`hello ${name}`).pipe(Effect.delay(10)),
  })
}

const NameEvent = Event({ Rename: { name: Schema.String } })
const nameField = valueMachine({
  value: Schema.String,
  initial: "ada",
  event: NameEvent,
  update: (_, event) => event.name,
})

// Leaving Running interrupts the run; Running has no Run: a second click is ignored.
const greet = taskMachine({
  input: Schema.String,
  success: Schema.String,
  run: (name: string) => Greeter.use((greeter) => greeter.greet(`${name}!`)),
})

const Greeting = component(() =>
  Effect.gen(function* () {
    const greeter = yield* Greeter
    const form = yield* useMachine(nameField)
    const saving = yield* useMachine(greet)
    const name = form.select((state) => state.value)
    const reply = yield* resource(name, greeter.greet)
    yield* Effect.forkScoped(Effect.logInfo("Greeting mounted"))
    return h.div(
      h.p(() => AsyncResult.getOrElse(reply(), () => "loading…")),
      h.input({
        onInput: (event) =>
          form.send(NameEvent.Rename({ name: event.currentTarget.value })),
      }),
      h.button({ onClick: () => saving.send(greet.run(name())) }, () => {
        const state = saving.state()
        return state._tag === "Running"
          ? "saving…"
          : state._tag === "Done"
            ? state.value
            : "save"
      }),
    )
  }),
)

it.live(
  "resources, machine tasks and scoped fibers run with the app's services",
  () =>
    Effect.gen(function* () {
      const container = document.createElement("div")
      yield* render(Greeting(), container)

      expect(container.textContent).toBe("loading…save")
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello adasave")

      const button = container.querySelector("button")!
      button.click()
      button.click() // ignored: Running has no Run transition
      expect(container.textContent).toBe("hello adasaving…")
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello adahello ada!")

      const input = container.querySelector("input")!
      input.value = "linus"
      input.dispatchEvent(new globalThis.Event("input"))
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello linushello ada!")
    }).pipe(Effect.scoped, Effect.provide(Greeter.layer)),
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
      provideService(h.div(Broken()), ErrorBoundary, ({ cause, component }) =>
        h.p(`${component} failed: ${Cause.squash(cause)}`),
      ),
      container,
    )
    expect(container.textContent).toBe("Broken failed: no data")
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

const CounterEvent = Event({ Increment: {} })
const counter = valueMachine({
  value: Schema.Number,
  initial: 0,
  event: CounterEvent,
  update: (count) => count + 1,
})

const Clicks = component(() =>
  Effect.gen(function* () {
    const clicks = yield* useMachine(counter)
    return h.button(
      {
        onClick: Effect.sleep(10).pipe(
          Effect.andThen(
            Effect.sync(() => clicks.send(CounterEvent.Increment)),
          ),
        ),
      },
      () => `saved ${clicks.state().value}`,
    )
  }),
)

it.live("an Effect handler runs once per press", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Clicks(), container)
    container.querySelector("button")!.click()
    container.querySelector("button")!.click()
    yield* Effect.sleep(20)
    expect(container.textContent).toBe("saved 1")
  }).pipe(Effect.scoped),
)
