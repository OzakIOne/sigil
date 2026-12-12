import { it } from "@effect/vitest"
import { Context, Effect, Fiber, Layer, Schema } from "effect"
import { AsyncResult, Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { component, h, provideService, render } from "sigil/dom"
import { Query, QueryClient } from "sigil/query"
import { History, Outlet, Route, Router, RouterView } from "sigil/router"
import { action, optimistic, signal } from "sigil/signal"

const key = Route.keys<{ readonly note: number }>()
const db = new Map<number, string>()
const lookups: Array<number> = []
const backend = { delay: 0, down: false }

class Notes extends Context.Service<
  Notes,
  { readonly get: (id: number) => Effect.Effect<string, "down"> }
>()("test/query/Notes") {
  static readonly layer = Layer.succeed(
    Notes,
    Notes.of({
      get: Effect.fnUntraced(function* (id: number) {
        lookups.push(id)
        // Read when the request starts, as a server would answer it.
        const title = db.get(id) ?? "?"
        if (backend.delay > 0) yield* Effect.sleep(backend.delay)
        if (backend.down) return yield* Effect.fail("down" as const)
        return title
      }),
    }),
  )
}

/** One query, read by a loader and by components. */
const noteQuery = Query.make({
  name: "note",
  lookup: (id: number) => Notes.use((notes) => notes.get(id)),
  keys: (id) => [key("note", id)],
  staleTime: 60_000,
  gcTime: 50,
})

const show = (result: AsyncResult.AsyncResult<string, "down">) =>
  AsyncResult.isSuccess(result)
    ? result.value
    : result._tag === "Failure"
      ? "failed"
      : "…"

/** A component that reads note `id()` on its own. */
const Title = component((props: { readonly id: () => number }) =>
  Effect.map(noteQuery.use(props.id), (note) => h.span(() => show(note()))),
)

const reset = () => {
  db.clear()
  db.set(1, "one")
  db.set(2, "two")
  lookups.length = 0
  backend.delay = 0
  backend.down = false
}

const services = QueryClient.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Reactivity.layer, Notes.layer)),
)

const wait = (ms: number) => Effect.sleep(ms)

it.live(
  "a component's query loads once, then reloads in place when its key is invalidated",
  () =>
    Effect.gen(function* () {
      reset()
      const container = document.createElement("div")
      backend.delay = 5
      yield* render(Title({ id: () => 1 }), container)
      expect(container.textContent).toBe("…")
      yield* wait(20)
      const text = container.querySelector("span")!.firstChild
      expect(container.textContent).toBe("one")

      db.set(1, "uno")
      yield* Reactivity.invalidate([key("note", 1)])
      yield* wait(1)
      // The old value stays while it reloads.
      expect(container.textContent).toBe("one")
      yield* wait(20)
      expect(container.textContent).toBe("uno")
      expect(container.querySelector("span")!.firstChild).toBe(text)
      expect(lookups).toEqual([1, 1])
    }).pipe(Effect.scoped, Effect.provide(services)),
)

it.live(
  "components reading the same argument share one lookup and one result",
  () =>
    Effect.gen(function* () {
      reset()
      backend.delay = 20
      const container = document.createElement("div")
      yield* render(
        h.div(Title({ id: () => 1 }), Title({ id: () => 1 })),
        container,
      )
      yield* wait(40)
      expect(container.textContent).toBe("oneone")
      expect(lookups).toEqual([1])
    }).pipe(Effect.scoped, Effect.provide(services)),
)

it.live("a component follows its argument", () =>
  Effect.gen(function* () {
    reset()
    const id = signal(1)
    const container = document.createElement("div")
    yield* render(Title({ id }), container)
    yield* wait(5)
    id.set(2)
    yield* wait(5)
    expect(container.textContent).toBe("two")
    // Back to 1: still fresh, no lookup.
    id.set(1)
    yield* wait(5)
    expect(container.textContent).toBe("one")
    expect(lookups).toEqual([1, 2])
  }).pipe(Effect.scoped, Effect.provide(services)),
)

it.live("a result nobody shows is not reloaded, but its next read is", () =>
  Effect.gen(function* () {
    reset()
    const id = signal(1)
    const container = document.createElement("div")
    yield* render(Title({ id }), container)
    yield* wait(5)
    id.set(2)
    yield* wait(5)
    yield* Reactivity.invalidate([key("note", 1)])
    yield* wait(5)
    expect(lookups).toEqual([1, 2])
    db.set(1, "uno")
    id.set(1)
    yield* wait(5)
    expect(container.textContent).toBe("uno")
    expect(lookups).toEqual([1, 2, 1])
  }).pipe(Effect.scoped, Effect.provide(services)),
)

it.live(
  "a failed lookup is a Failure; an unused result is collected after gcTime",
  () =>
    Effect.gen(function* () {
      reset()
      backend.down = true
      const client = yield* QueryClient
      const container = document.createElement("div")
      yield* Effect.scoped(render(Title({ id: () => 1 }), container))
      expect(client.size()).toBe(1)
      yield* wait(80)
      expect(client.size()).toBe(0)
      const shown = document.createElement("div")
      yield* render(Title({ id: () => 1 }), shown)
      yield* wait(5)
      expect(shown.textContent).toBe("failed")
    }).pipe(Effect.scoped, Effect.provide(services)),
)

const rootRoute = Route.root()
const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.NumberFromString },
  loader: ({ params }) => noteQuery.get(params.id),
  reactivityKeys: ({ params }) => noteQuery.keys(params.id),
  staleTime: 60_000,
})

it.live(
  "a loader and a component on its page share the result; one key reloads both",
  () =>
    Effect.gen(function* () {
      reset()
      const container = document.createElement("div")
      const router = yield* Router.make({
        root: rootRoute,
        pages: [
          Route.page(rootRoute, () => h.main(Outlet())),
          Route.page(noteRoute, (note) =>
            h.article(
              h.h1(() => note.data()),
              Title({ id: () => note.params.id }),
            ),
          ),
        ],
      })
      yield* router.settled
      yield* render(provideService(RouterView(), Router, router), container)
      yield* wait(5)
      expect(container.querySelector("h1")!.textContent).toBe("one")
      expect(container.querySelector("span")!.textContent).toBe("one")
      // The component found the loader's result: one lookup for both.
      expect(lookups).toEqual([1])

      db.set(1, "uno")
      yield* Reactivity.invalidate([key("note", 1)])
      yield* wait(Router.defaults.reloadDelay + 20)
      expect(container.querySelector("h1")!.textContent).toBe("uno")
      expect(container.querySelector("span")!.textContent).toBe("uno")
      expect(lookups).toEqual([1, 1])
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.merge(History.layerMemory("/notes/1"), services)),
    ),
)

it.live(
  "an invalidation during a load reloads once that load lands; its old answer is never shown",
  () =>
    Effect.gen(function* () {
      reset()
      const container = document.createElement("div")
      yield* render(Title({ id: () => 1 }), container)
      yield* wait(5)
      expect(container.textContent).toBe("one")
      backend.delay = 20
      // A reload starts, then a write lands while it is on its way.
      yield* Reactivity.invalidate([key("note", 1)])
      yield* wait(5)
      db.set(1, "uno")
      yield* Reactivity.invalidate([key("note", 1)])
      yield* wait(25)
      // The first reload's answer is dropped: the page did not go back to it.
      expect(container.textContent).toBe("one")
      yield* wait(25)
      expect(container.textContent).toBe("uno")
      expect(lookups).toEqual([1, 1, 1])
    }).pipe(Effect.scoped, Effect.provide(services)),
)

it.live(
  "a loader waiting on a load that was invalidated gets the new answer",
  () =>
    Effect.gen(function* () {
      reset()
      backend.delay = 20
      const fiber = yield* Effect.forkChild(noteQuery.get(1))
      yield* wait(5)
      db.set(1, "uno")
      yield* Reactivity.invalidate([key("note", 1)])
      expect(yield* Fiber.join(fiber)).toBe("uno")
    }).pipe(Effect.scoped, Effect.provide(services)),
)

/** A list query whose answer is the database as it was when the lookup started. */
const items: Array<string> = []
const itemsKey = Route.keys<{ readonly items: void }>()
const itemsQuery = Query.make({
  name: "items",
  lookup: (list: "all") =>
    Effect.suspend(() => {
      void list
      const snapshot = [...items]
      return Effect.as(Effect.sleep(backend.delay), snapshot)
    }),
  keys: () => [itemsKey("items")],
  staleTime: 60_000,
})

it.live(
  "an optimistic update survives an answer that left before the write",
  () =>
    Effect.gen(function* () {
      reset()
      items.splice(0, items.length, "a")
      let add!: (item: string) => void
      const List = component(() =>
        Effect.gen(function* () {
          const loaded = yield* itemsQuery.use(() => "all" as const)
          const list = optimistic(() =>
            AsyncResult.getOrElse(loaded(), (): ReadonlyArray<string> => []),
          )
          const write = yield* action((item: string) =>
            Effect.scoped(
              Effect.gen(function* () {
                yield* list.apply((all) => [...all, item])
                items.push(item)
                yield* Reactivity.invalidate([itemsKey("items")])
              }),
            ),
          )
          add = write.run
          return h.p(() => list.value().join(","))
        }),
      )
      const container = document.createElement("div")
      yield* render(List(), container)
      yield* wait(5)
      expect(container.textContent).toBe("a")
      // A reload is on its way with ["a"] when "b" is written.
      backend.delay = 20
      yield* Reactivity.invalidate([itemsKey("items")])
      yield* wait(5)
      add("b")
      expect(container.textContent).toBe("a,b")
      yield* wait(20)
      // The old reload landed: "b" must not disappear.
      expect(container.textContent).toBe("a,b")
      yield* wait(30)
      expect(container.textContent).toBe("a,b")
    }).pipe(Effect.scoped, Effect.provide(services)),
)
