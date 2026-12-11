import { it } from "@effect/vitest"
import { Effect, Schema, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { provideService, render } from "sigil/dom"
import { History, Outlet, Route, Router, RouterView } from "sigil/router"
import { events } from "sigil/sse"

/** A store the loaders read; tests write it, then invalidate keys as a backend would. */
const db = new Map<number, string>()
const loads: Array<string> = []

const rootRoute = Route.root({
  notFoundComponent: () => <p>gone</p>,
})

const listRoute = Route.make(rootRoute, {
  path: "notes",
  loader: () =>
    Effect.sync(() => {
      loads.push("list")
      return [...db.values()]
    }),
  reactivityKeys: () => ["notes"],
  // Fresh for a minute: without keys, nothing would reload these loaders.
  staleTime: 60_000,
})

const noteRoute = Route.make(listRoute, {
  path: ":id",
  params: { id: Schema.NumberFromString },
  loader: ({ params }) =>
    Effect.suspend(() => {
      loads.push(`note ${params.id}`)
      const title = db.get(params.id)
      return title === undefined
        ? Effect.fail(Route.notFound())
        : Effect.succeed(title)
    }),
  reactivityKeys: ({ params }) => [`note:${params.id}`],
  staleTime: 60_000,
})

const pages = [
  Route.page(rootRoute, () => (
    <main>
      <Outlet />
    </main>
  )),
  Route.page(listRoute, (list) => (
    <section>
      <ul>{() => list.data().join(",")}</ul>
      <Outlet />
    </section>
  )),
  Route.page(noteRoute, (note) => <h1>{() => note.data()}</h1>),
] as const

/** Renders the router at the memory History's URL and waits for its first navigation. */
const mounted = Effect.gen(function* () {
  db.clear()
  db.set(1, "one")
  db.set(2, "two")
  const container = document.createElement("div")
  const router = yield* Router.make({ root: rootRoute, pages })
  yield* render(provideService(RouterView(), Router, router), container)
  yield* router.settled
  loads.length = 0
  return { container, router, history: yield* History }
})

const provide = (url: string) =>
  Effect.provide([History.layerMemory(url), Reactivity.layer])

/** Lets the reload fibers that an invalidation forked run. */
const flush = Effect.sleep(5)

it.live("invalidating a shown loader's key reloads it in place", () =>
  Effect.gen(function* () {
    const { container } = yield* mounted
    const heading = container.querySelector("h1")!
    expect(heading.textContent).toBe("one")

    db.set(1, "uno")
    yield* Reactivity.invalidate(["note:1"])
    yield* flush

    expect(container.querySelector("h1")).toBe(heading)
    expect(heading.textContent).toBe("uno")
    // Only the loader that reads the key ran; the layout kept its data.
    expect(loads).toEqual(["note 1"])
    expect(container.querySelector("ul")!.textContent).toBe("one,two")
  }).pipe(Effect.scoped, provide("/notes/1")),
)

it.live("a write's mutation reloads every loader that reads its key", () =>
  Effect.gen(function* () {
    const { container } = yield* mounted
    const add = (title: string) =>
      Effect.sync(() => db.set(db.size + 1, title)).pipe(
        Reactivity.mutation(["notes"]),
      )

    yield* add("three")
    yield* flush

    expect(container.querySelector("ul")!.textContent).toBe("one,two,three")
    expect(loads).toEqual(["list"])
  }).pipe(Effect.scoped, provide("/notes/1")),
)

it.live(
  "an invalidated result that is not shown loads again on the next visit",
  () =>
    Effect.gen(function* () {
      const { container, router, history } = yield* mounted
      history.push("/notes/1")
      yield* router.settled
      loads.length = 0

      db.set(2, "deux")
      yield* Reactivity.invalidate(["note:2"])
      yield* flush
      // Not shown: nothing runs until it is visited.
      expect(loads).toEqual([])

      history.push("/notes/2")
      yield* router.settled
      expect(loads).toEqual(["note 2"])
      expect(container.querySelector("h1")!.textContent).toBe("deux")

      // Without an invalidation, the fresh cached result is reused.
      history.push("/notes/1")
      yield* router.settled
      expect(loads).toEqual(["note 2"])
    }).pipe(Effect.scoped, provide("/notes/2")),
)

it.live(
  "a reload that fails with not found shows the not-found component",
  () =>
    Effect.gen(function* () {
      const { container } = yield* mounted
      db.delete(1)
      yield* Reactivity.invalidate(["note:1"])
      yield* flush
      expect(container.querySelector("h1")).toBeNull()
      expect(container.textContent).toContain("gone")
    }).pipe(Effect.scoped, provide("/notes/1")),
)

it.live("closing the router's Scope stops listening to keys", () =>
  Effect.gen(function* () {
    const reactivity = yield* Reactivity.make
    let listening = 0
    const counted = Reactivity.Reactivity.of({
      ...reactivity,
      registerUnsafe: (keys, handler) => {
        listening++
        const cancel = reactivity.registerUnsafe(keys, handler)
        return () => {
          listening--
          cancel()
        }
      },
    })
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* mounted
        expect(listening).toBe(2)
      }),
    ).pipe(Effect.provideService(Reactivity.Reactivity, counted))
    expect(listening).toBe(0)
    yield* reactivity.invalidate(["note:1", "notes"])
    yield* flush
    expect(loads).toEqual([])
  }).pipe(Effect.provide(History.layerMemory("/notes/1"))),
)

it.live("a match that is neither shown nor cached stops listening", () =>
  Effect.gen(function* () {
    const reactivity = yield* Reactivity.make
    const keys: Array<unknown> = []
    const counted = Reactivity.Reactivity.of({
      ...reactivity,
      registerUnsafe: (input, handler) => {
        keys.push(...(input as ReadonlyArray<unknown>))
        const cancel = reactivity.registerUnsafe(input, handler)
        return () => {
          keys.splice(keys.indexOf((input as ReadonlyArray<unknown>)[0]), 1)
          cancel()
        }
      },
    })
    yield* Effect.gen(function* () {
      const { router, history } = yield* mounted
      expect(keys.toSorted()).toEqual(["note:2", "notes"])
      // Leaving /notes/2 keeps its cached result, so it still listens.
      history.push("/notes/1")
      yield* router.settled
      expect(keys.toSorted()).toEqual(["note:1", "note:2", "notes"])
      // Once its result is dropped and it is not shown, it stops.
      yield* reactivity.invalidate(["note:2"])
      yield* flush
      history.push("/notes/1?again")
      yield* router.settled
      expect(keys.toSorted()).toEqual(["note:1", "notes"])
    }).pipe(
      Effect.scoped,
      Effect.provideService(Reactivity.Reactivity, counted),
    )
  }).pipe(Effect.provide(History.layerMemory("/notes/2"))),
)

/** An HttpClient that answers with one text/event-stream body the test writes to. */
const fakeServer = () => {
  const writers: Array<(text: string) => void> = []
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          writers.push((text) =>
            controller.enqueue(new TextEncoder().encode(text)),
          )
        },
      })
      return HttpClientResponse.fromWeb(
        request,
        new Response(body, {
          headers: { "content-type": "text/event-stream" },
        }),
      )
    }),
  )
  return { client, send: (text: string) => writers.at(-1)!(text) }
}

it.live(
  "a server-sent invalidation updates the page: a live query end to end",
  () =>
    Effect.gen(function* () {
      const server = fakeServer()
      const { container } = yield* mounted
      // The app's side of the live channel: each event names keys to invalidate.
      yield* events("/invalidations", Schema.Array(Schema.String)).pipe(
        Stream.runForEach((event) => Reactivity.invalidate(event.data)),
        Effect.provideService(HttpClient.HttpClient, server.client),
        Effect.forkScoped,
      )
      yield* flush

      db.set(3, "three")
      db.set(1, "uno")
      server.send(`data: ["notes","note:1"]\n\n`)
      yield* flush

      expect(container.querySelector("ul")!.textContent).toBe("uno,two,three")
      expect(container.querySelector("h1")!.textContent).toBe("uno")
      expect(loads.toSorted()).toEqual(["list", "note 1"])
    }).pipe(Effect.scoped, provide("/notes/1")),
)
