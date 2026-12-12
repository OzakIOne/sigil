import { it } from "@effect/vitest"
import { Cause, Context, Data, Effect, Layer } from "effect"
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
import { type Accessor, action, resource, signal } from "sigil/signal"

class Greeter extends Context.Service<
  Greeter,
  { readonly greet: (name: string) => Effect.Effect<string> }
>()("docs/Greeter") {
  static readonly layer = Layer.succeed(Greeter, {
    greet: (name) => Effect.succeed(`hello ${name}`).pipe(Effect.delay(10)),
  })
}

const Greeting = component((props: { readonly name: Accessor<string> }) =>
  Effect.gen(function* () {
    const greeter = yield* Greeter
    const greeting = yield* resource(props.name, greeter.greet)
    const save = yield* action((name: string) => greeter.greet(`${name}!`))
    yield* Effect.forkScoped(Effect.logInfo("Greeting mounted"))
    return h.div(
      h.p(() => AsyncResult.getOrElse(greeting(), () => "loading…")),
      h.button({ onClick: () => save.run("grace") }, () =>
        save.pending()
          ? "saving…"
          : AsyncResult.getOrElse(save.result(), () => "save"),
      ),
    )
  }),
)

it.live(
  "resources, actions and scoped fibers run with the app's services",
  () =>
    Effect.gen(function* () {
      const name = signal("ada")
      const container = document.createElement("div")
      yield* render(Greeting({ name }), container)

      expect(container.textContent).toBe("loading…save")
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello adasave")

      container.querySelector("button")!.click()
      name.set("linus")
      expect(container.textContent).toBe("hello adasaving…")
      yield* Effect.sleep(20)
      expect(container.textContent).toBe("hello linushello grace!")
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

const Save = component(() => {
  const saved = signal(0)
  return h.button(
    {
      onClick: Effect.sleep(10).pipe(
        Effect.andThen(Effect.sync(() => saved.update((n) => n + 1))),
      ),
    },
    () => `saved ${saved()}`,
  )
})

it.live("an Effect handler runs once per press", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Save(), container)
    container.querySelector("button")!.click()
    container.querySelector("button")!.click()
    yield* Effect.sleep(20)
    expect(container.textContent).toBe("saved 1")
  }).pipe(Effect.scoped),
)
