import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Actor, simulate } from "sigil/machine"
import { Port } from "sigil/port"
import { expect } from "vitest"
import { check, label, role, Scene, text } from "sigil/test"
import {
  BoardEvent,
  BoardState,
  boardMachine,
  CONFIRM_MS,
  shown,
} from "../src/board.ts"
import { BoardView } from "../src/BoardView.tsx"
import { LIST_LIMIT, makeDb, seed } from "../src/db.ts"
import { boardRoutes } from "../src/server.ts"
import { between } from "../src/order.ts"
import { Board } from "../src/types.ts"
import { boardPort, layerBoard } from "../src/wire.ts"
import { inProcess } from "./wire.ts"

const me = { id: "quickotter1", name: "quick-otter" }
const other = { id: "calmheron22", name: "calm-heron" }

/** The app and the board's server (its real routes, in this process); a write lands after 200 ms. */
const open = (db = makeDb()) =>
  Scene.make(BoardView({ me }), {
    layers: [inProcess(boardRoutes(db, 200)), layerBoard(me)],
  }).pipe(Effect.map((scene) => ({ scene, db })))

const list = (name: string) => role("region", { name })

it.effect("shows the board and who is here", () =>
  Effect.gen(function* () {
    const { scene } = yield* open()
    yield* scene.expect(role("heading", { name: "Board" })).toBeVisible
    yield* scene.expect(role("listitem").in(label("Here now"))).toHaveText("QO")
    yield* scene
      .expect(text(/^(Drag me|Open this|Rename a card)/).in(list("To do")))
      .toHaveTexts([
        "Drag me to another list",
        "Open this page in a second tab",
        "Rename a card",
      ])
  }).pipe(Effect.scoped),
)

it.effect("a new card shows at once and stays when the board confirms it", () =>
  Effect.gen(function* () {
    const { scene, db } = yield* open()
    yield* scene.type(label("Add a card").in(list("Done")), "Ship it")
    yield* scene.press("Enter", label("Add a card").in(list("Done")), {
      running: ["board"],
    })
    // Shown before the server has it.
    yield* scene.expect(role("button", { name: "Ship it" }).in(list("Done")))
      .toBeVisible
    expect(db.view(null).cards.some((c) => c.title === "Ship it")).toBe(false)
    yield* scene.settle
    yield* scene.expect(role("button", { name: "Ship it" }).in(list("Done")))
      .toBeVisible
    expect(
      db.view(null).cards.filter((c) => c.title === "Ship it"),
    ).toHaveLength(1)
  }).pipe(Effect.scoped),
)

it.effect("Alt+arrow moves a card to the next list, keeping the focus", () =>
  Effect.gen(function* () {
    const { scene, db } = yield* open()
    const card = role("listitem", { name: /^Drag me to another list/ })
    yield* scene.press("Alt+ArrowRight", card)
    yield* scene.expect(
      role("button", { name: "Drag me to another list" }).in(list("Doing")),
    ).toBeVisible
    yield* scene.expect(card).toBeFocused
    expect(
      db.view(null).cards.find((c) => c.title === "Drag me to another list")
        ?.listId,
    ).toBe("seeddoing")
  }).pipe(Effect.scoped),
)

it.effect(
  "a move into a full list lands, then goes back, and the list says why",
  () =>
    Effect.gen(function* () {
      const full = seed()
      const done = Array.from({ length: LIST_LIMIT }, (_, i) => ({
        id: `fullcard${i}`,
        listId: "seeddone",
        title: `Done ${i}`,
        pos: between(i === 0 ? undefined : `${i}`),
      }))
      const db = makeDb({ ...full, cards: [...full.cards, ...done] })
      const { scene } = yield* open(db)
      const card = role("listitem", { name: /^Add a card below/ })
      yield* scene.press("Alt+ArrowRight", card, { running: ["board"] })
      yield* scene.expect(
        role("button", { name: "Add a card below" }).in(list("Done")),
      ).toBeVisible
      yield* scene.settle
      yield* scene.expect(
        role("button", { name: "Add a card below" }).in(list("Doing")),
      ).toBeVisible
      yield* scene
        .expect(role("alert").in(list("Done")))
        .toHaveText('"Done" is full (8 cards)')
    }).pipe(Effect.scoped),
)

it.effect("renaming a card edits in place and commits on Enter", () =>
  Effect.gen(function* () {
    const { scene, db } = yield* open()
    yield* scene.click(role("button", { name: "Rename a card" }))
    yield* scene.type(label("Card title"), "Renamed")
    yield* scene.press("Enter", label("Card title"))
    yield* scene.expect(role("button", { name: "Renamed" })).toBeVisible
    expect(db.view(null).cards.some((c) => c.title === "Renamed")).toBe(true)
  }).pipe(Effect.scoped),
)

it.effect("another person's move and arrival show without a reload", () =>
  Effect.gen(function* () {
    const { scene, db } = yield* open()
    yield* scene.run(
      Effect.sync(() => {
        db.join(other)
        db.commit(other.id, {
          _tag: "MoveCard",
          mutation: "othermove1",
          id: "seedtodocard1",
          listId: "seeddone",
          pos: between(),
        })
      }),
    )
    yield* scene
      .expect(role("listitem").in(label("Here now")))
      .toHaveTexts(["QO", "CH"])
    yield* scene.expect(
      role("button", { name: "Open this page in a second tab" }).in(
        list("Done"),
      ),
    ).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect(
  "a write the board does not confirm in time goes back, and the list says why",
  () =>
    Effect.gen(function* () {
      // The server takes longer than CONFIRM_MS to commit anything.
      const db = makeDb()
      const { scene } = yield* Scene.make(BoardView({ me }), {
        layers: [inProcess(boardRoutes(db, CONFIRM_MS * 2)), layerBoard(me)],
      }).pipe(Effect.map((scene) => ({ scene })))
      const card = role("listitem", { name: /^Drag me to another list/ })
      yield* scene.press("Alt+ArrowRight", card, { running: ["board"] })
      yield* scene.expect(
        role("button", { name: "Drag me to another list" }).in(list("Doing")),
      ).toBeVisible
      yield* scene.advance(CONFIRM_MS)
      yield* scene.expect(
        role("button", { name: "Drag me to another list" }).in(list("To do")),
      ).toBeVisible
      yield* scene
        .expect(role("alert").in(list("Doing")))
        .toHaveText("Not saved: the board did not answer")
    }).pipe(Effect.scoped),
)

// The machine alone: transitions, no work.
const board = (patch: Partial<Board> = {}): Board => ({ ...seed(), ...patch })

const moveOf = (mutation: string, id = "seedtodocard0") => ({
  _tag: "MoveCard" as const,
  mutation,
  id,
  listId: "seeddone",
  pos: between(),
})

it.effect("a write stays shown until the board lists it as applied", () =>
  Effect.gen(function* () {
    const move = moveOf("mymove0001")
    const result = yield* simulate(
      boardMachine,
      [
        BoardEvent.Received({ board: board() }),
        BoardEvent.Change({ write: move }),
        BoardEvent.Received({ board: board({ applied: [move.mutation] }) }),
      ],
      { input: me },
    )
    expect(result.states.map((s) => s._tag)).toEqual([
      "Loading",
      "Live",
      "Live",
      "Live",
    ])
    // Not carried yet: shown in its new list.
    expect(
      shown(result.states[2]!).cards.find((c) => c.id === move.id)?.listId,
    ).toBe("seeddone")
    // Carried: the overlay is gone, and the server's board (unchanged here) shows.
    const last = result.finalState
    expect(last._tag === "Live" && last.pending).toEqual([])
  }),
)

// The machine with its work, on a port JS land answers (`Port.app`: always open).
const running = Effect.gen(function* () {
  const app = Port.app(boardPort)
  const sent: Array<string> = []
  app.ports.board.subscribe((message) => {
    sent.push((message as { write: { mutation: string } }).write.mutation)
  })
  const connected = yield* Layer.build(app.layer)
  const handle = yield* Actor.make(boardMachine, { input: me }).pipe(
    Effect.provide(connected),
  )
  const confirm = (...applied: ReadonlyArray<string>) =>
    app.ports.board.send({
      _tag: "Board",
      board: Schema.encodeSync(Board)(board({ applied: [...applied] })),
    })
  confirm()
  return { handle, sent, confirm }
})

it.effect(
  "writes are sent one at a time, in order: the next once the board confirms the first",
  () =>
    Effect.gen(function* () {
      const { handle, sent, confirm } = yield* running
      handle.send.Change({ write: moveOf("first00001") })
      handle.send.Change({ write: moveOf("second0001", "seedtodocard1") })
      expect(sent).toEqual(["first00001"])
      confirm("first00001")
      expect(sent).toEqual(["first00001", "second0001"])
      confirm("first00001", "second0001")
      expect(handle.select((s) => s._tag === "Live" && s.pending)()).toEqual([])
    }).pipe(Effect.scoped),
)

it.effect(
  "each write has its own confirm timeout: the next one gets a full one",
  () =>
    Effect.gen(function* () {
      const { handle, sent } = yield* running
      handle.send.Change({ write: moveOf("first00001") })
      yield* TestClock.adjust(CONFIRM_MS / 2)
      handle.send.Change({ write: moveOf("second0001", "seedtodocard1") })
      yield* TestClock.adjust(CONFIRM_MS / 2)
      // The first timed out and went; the second was sent then, not when it was made.
      expect(sent).toEqual(["first00001", "second0001"])
      const errors = handle.select((s) => s._tag === "Live" && s.errors)
      expect(errors()).toEqual({
        seeddone: "Not saved: the board did not answer",
      })
      yield* TestClock.adjust(CONFIRM_MS - 1)
      expect(
        handle.select((s) => s._tag === "Live" && s.pending.length)(),
      ).toBe(1)
      yield* TestClock.adjust(1)
      expect(
        handle.select((s) => s._tag === "Live" && s.pending.length)(),
      ).toBe(0)
    }).pipe(Effect.scoped),
)

it.effect(
  "after a cut, the write not confirmed yet is sent again when it opens",
  () =>
    Effect.gen(function* () {
      const { handle, sent } = yield* running
      handle.send.Change({ write: moveOf("mymove0002") })
      handle.send.Link({ status: "Reconnecting" })
      // While cut, its confirm timeout does not run.
      yield* TestClock.adjust(CONFIRM_MS * 2)
      expect(sent).toEqual(["mymove0002"])
      handle.send.Link({ status: "Open" })
      expect(sent).toEqual(["mymove0002", "mymove0002"])
      expect(
        handle.select((s) => s._tag === "Live" && s.pending.length)(),
      ).toBe(1)
    }).pipe(Effect.scoped),
)

it.effect("the status shows only while the board is not connected", () =>
  Effect.gen(function* () {
    const { scene } = yield* open()
    yield* scene.expect(role("heading", { name: "Board" })).toBeVisible
    yield* scene.expect(role("status")).toBeAbsent
  }).pipe(Effect.scoped),
)

it.effect("a pending write is pending once: the key its work runs under", () =>
  check(
    boardMachine,
    (state: BoardState) =>
      state._tag !== "Live" ||
      new Set(state.pending.map((write) => write.mutation)).size ===
        state.pending.length,
    { runs: 100, input: me },
  ),
)
