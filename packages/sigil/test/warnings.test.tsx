import { it } from "@effect/vitest"
import { Context, Effect, Layer, Logger } from "effect"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { component, h, provideService, render } from "sigil/dom"
import { History, Outlet, Route, Router, RouterView } from "sigil/router"
import { resource } from "sigil/signal"

/** Collects the codes of the warnings logged while `effect` runs. */
const codesOf = Effect.fnUntraced(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
) {
  const codes: Array<string> = []
  yield* effect.pipe(
    Effect.provide(
      Logger.layer([
        Logger.make(({ message }) => {
          const text = [message].flat().join(" ")
          const code = /\[(SIGIL_\w+)\]/.exec(text)
          if (code !== null) codes.push(code[1]!)
        }),
      ]),
    ),
  )
  return codes
})

const getNote = (id: number) => Effect.as(Effect.sleep(10), `note ${id}`)

const Row = component((props: { readonly id: number }) =>
  Effect.map(
    resource(() => props.id, getNote),
    (note) => h.li(() => (note()._tag === "Success" ? "loaded" : "…")),
  ),
)

it.live("the same lookup in flight twice for one key is a duplicate", () =>
  Effect.gen(function* () {
    const codes = yield* codesOf(
      Effect.scoped(
        Effect.andThen(
          render(
            h.ul(Row({ id: 1 }), Row({ id: 1 }), Row({ id: 2 })),
            document.createElement("div"),
          ),
          Effect.sleep(20),
        ),
      ),
    )
    // Two rows ask for note 1 at once: one warning; note 2 is asked once.
    expect(codes).toEqual(["SIGIL_DUPLICATE_LOAD"])
  }),
)

it.live(
  "the same key asked again after the first run ended is not a duplicate",
  () =>
    Effect.gen(function* () {
      const codes = yield* codesOf(
        Effect.scoped(
          Effect.gen(function* () {
            yield* render(Row({ id: 1 }), document.createElement("div"))
            yield* Effect.sleep(20)
            yield* render(Row({ id: 1 }), document.createElement("div"))
            yield* Effect.sleep(20)
          }),
        ),
      )
      expect(codes).toEqual([])
    }),
)

const routed = (beforeLoadMs: number) => {
  const rootRoute = Route.root()
  const accountRoute = Route.make(rootRoute, {
    path: "account",
    beforeLoad: () => Effect.as(Effect.sleep(beforeLoadMs), { user: "ada" }),
    loader: () => Effect.succeed("account"),
  })
  return Effect.gen(function* () {
    const router = yield* Layer.build(
      Router.layer({
        root: rootRoute,
        pages: [
          Route.page(rootRoute, () => h.main(Outlet())),
          Route.page(accountRoute, (match) => h.p(match.data)),
        ],
        defaults: { slowBeforeLoadMs: 30 },
      }),
    ).pipe(Effect.map(Context.get(Router)))
    yield* render(
      provideService(RouterView(), Router, router),
      document.createElement("div"),
    )
    yield* router.settled
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.merge(History.layerMemory("/account"), Reactivity.layer),
    ),
  )
}

it.live("a slow beforeLoad with loaders waiting below it is a waterfall", () =>
  Effect.gen(function* () {
    expect(yield* codesOf(routed(60))).toEqual(["SIGIL_LOADER_WATERFALL"])
    expect(yield* codesOf(routed(0))).toEqual([])
  }),
)
