import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { provideService, render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { useMachine } from "sigil/machine"
import { History, Outlet, Route, Router, RouterView } from "sigil/router"

const LampState = State({ Off: {}, On: {} })
const LampEvent = Event({ Switch: {} })
const lamp = Machine.make({
  state: LampState,
  event: LampEvent,
  initial: LampState.Off,
})
  .on(LampState.Off, LampEvent.Switch, () => LampState.On)
  .on(LampState.On, LampEvent.Switch, () => LampState.Off)

/** Saving a note: a task owned by `Saving`. */
const SaverState = State({ Idle: {}, Saving: { id: Schema.Number } })
const SaverEvent = Event({ Save: { id: Schema.Number }, Saved: {} })
const saver = Machine.make({
  state: SaverState,
  event: SaverEvent,
  initial: SaverState.Idle,
})
  .on(SaverState.Idle, SaverEvent.Save, ({ event }) =>
    SaverState.Saving({ id: event.id }),
  )
  .task(
    SaverState.Saving,
    ({ state }) => Effect.sync(() => saved.push(state.id)),
    { onSuccess: () => SaverEvent.Saved },
  )
  .on(SaverState.Saving, SaverEvent.Saved, () => SaverState.Idle)

const saved: Array<number> = []

const titles = new Map([
  [1, "one"],
  [2, "two"],
])
const key = Route.keys<{ readonly note: number }>()
const rootRoute = Route.root({})
const noteRoute = Route.make(rootRoute, {
  id: "note",
  path: "notes/:id",
  params: { id: Schema.NumberFromString },
  // Slower than `slowBeforeLoadMs` below: reports SIGIL_LOADER_WATERFALL.
  beforeLoad: () => Effect.as(Effect.sleep(5), undefined),
  loader: ({ params }) => Effect.sync(() => titles.get(params.id) ?? "?"),
  reactivityKeys: ({ params }) => [key("note", params.id)],
})

const pages = [
  Route.page(rootRoute, () => (
    <main>
      <Outlet />
    </main>
  )),
  Route.page(noteRoute, (note) =>
    Effect.gen(function* () {
      const handle = yield* useMachine(lamp, { name: "lamp" })
      const save = yield* useMachine(saver, { name: "saver" })
      return (
        <article>
          <h1>{() => note.data()}</h1>
          <button id="lamp" onClick={() => handle.send.Switch()}>
            {() => handle.state()._tag}
          </button>
          <button
            id="save"
            onClick={() => save.send.Save({ id: note.params.id })}
          >
            save
          </button>
        </article>
      )
    }),
  ),
] as const

const app = Effect.gen(function* () {
  const container = document.createElement("div")
  const router = yield* Router.make({
    root: rootRoute,
    pages,
    defaults: { slowBeforeLoadMs: 1 },
  })
  yield* render(provideService(RouterView(), Router, router), container)
  yield* router.settled
  const click = (id: string) =>
    container.querySelector<HTMLButtonElement>(`#${id}`)!.click()
  return { container, router, click }
})

const provide = <L extends Layer.Layer<never> | undefined>(log?: L) =>
  Effect.provide(
    Layer.mergeAll(
      History.layerMemory("/notes/1"),
      Reactivity.layer,
      ...(log === undefined ? [] : [log as Layer.Layer<never>]),
    ),
  )

/** Lets the reload that an invalidation scheduled run. */
const flush = Effect.sleep(Router.defaults.reloadDelay + 20)

it.live(
  "the event log records navigations, loaders, reloads, transitions (with machine tasks) and diagnostics in order",
  () =>
    Effect.gen(function* () {
      const { container, click } = yield* app
      expect(container.querySelector("h1")!.textContent).toBe("one")

      click("lamp")
      expect(container.querySelector("#lamp")!.textContent).toBe("On")
      yield* Effect.sleep(5)
      click("save")
      yield* Effect.sleep(5)
      expect(saved).toContain(1)
      titles.set(1, "uno")
      yield* Reactivity.invalidate([key("note", 1)])
      yield* flush
      expect(container.querySelector("h1")!.textContent).toBe("uno")

      const entries = (yield* EventLog).entries()
      const shown = entries.map((entry) => {
        const detail = entry.detail as Record<string, unknown>
        return `${entry.kind} ${entry.name}${typeof detail?.phase === "string" ? ` ${detail.phase}` : ""}`
      })
      expect(shown).toEqual([
        "navigate start",
        "diagnostic SIGIL_LOADER_WATERFALL",
        "loader note",
        "actor lamp start",
        "actor saver start",
        "navigate commit",
        "transition lamp",
        "transition saver",
        "transition saver",
        "reload note",
        "loader note",
      ])
      expect(entries.map((entry) => entry.seq)).toEqual(
        entries.map((_, i) => i + 1),
      )

      const [
        start,
        diagnostic,
        loader,
        lampStart,
        ,
        commit,
        transition,
        saving,
        done,
        reload,
      ] = entries
      // The navigation, its beforeLoad's diagnostic and its loader share one trace.
      expect(start!.traceId).toBeDefined()
      expect(diagnostic!.traceId).toBe(start!.traceId)
      expect(loader!.traceId).toBe(start!.traceId)
      expect(commit!.traceId).toBe(start!.traceId)
      expect(loader!.spanId).not.toBe(start!.spanId)
      expect(start!.detail).toEqual({ href: "/notes/1" })
      expect(commit!.detail).toMatchObject({
        href: "/notes/1",
        status: "success",
      })
      expect(loader!.detail).toMatchObject({
        match: "note|[1]|",
        preload: false,
        outcome: "success",
      })
      // Each actor has a session id, its encoded state at start and after each transition, and each event's fields.
      expect(lampStart!.detail).toEqual({
        actor: "lamp#1",
        phase: "start",
        state: { _tag: "Off" },
      })
      expect(transition!.detail).toEqual({
        actor: "lamp#1",
        from: "Off",
        to: "On",
        event: "Switch",
        fields: {},
        state: { _tag: "On" },
      })
      expect(saving!.detail).toEqual({
        actor: "saver#1",
        from: "Idle",
        to: "Saving",
        event: "Save",
        fields: { id: 1 },
        state: { _tag: "Saving", id: 1 },
      })
      expect(saving!.detail).toMatchObject({ from: "Idle", to: "Saving" })
      expect(done!.detail).toMatchObject({
        from: "Saving",
        to: "Idle",
        event: "Saved",
      })
      expect(reload!.detail).toEqual({ match: "note|[1]|", shown: true })
      // The reload's loader is in the reload's trace, not the navigation's.
      const reloaded = entries[10]!
      expect(reloaded.traceId).toBe(reload!.traceId)
      expect(reloaded.traceId).not.toBe(start!.traceId)
    }).pipe(Effect.scoped, provide(EventLog.layer())),
)

it.live("the ring buffer keeps the last `capacity` entries", () =>
  Effect.gen(function* () {
    yield* app
    const entries = (yield* EventLog).entries()
    expect(entries.map((entry) => entry.seq)).toEqual([4, 5, 6])
  }).pipe(Effect.scoped, provide(EventLog.layer({ capacity: 3 }))),
)

it.live("without EventLog.layer nothing is recorded and the app works", () =>
  Effect.gen(function* () {
    const { container, click } = yield* app
    click("lamp")
    click("save")
    yield* Effect.sleep(5)
    expect(container.querySelector("#lamp")!.textContent).toBe("On")
    const log = yield* EventLog
    expect(log.enabled).toBe(false)
    expect(log.entries()).toEqual([])
  }).pipe(Effect.scoped, provide()),
)
