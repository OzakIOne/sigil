import { it } from "@effect/vitest"
import { Effect } from "effect"
import { simulate } from "sigil/machine"
import { expect } from "vitest"
import { check, label, role, Scene, text } from "sigil/test"
import { BoardEvent, BoardState, boardMachine, shown } from "../src/board.ts"
import { BoardView } from "../src/BoardView.tsx"
import { LIST_LIMIT, makeDb, seed } from "../src/db.ts"
import { boardRoutes } from "../src/server.ts"
import { between } from "../src/order.ts"
import type { Board } from "../src/types.ts"
import { layerBoard } from "../src/wire.ts"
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

// The machine alone: transitions, no work.
const board = (patch: Partial<Board> = {}): Board => ({ ...seed(), ...patch })

it.effect("a write stays shown until the board lists it as applied", () =>
  Effect.gen(function* () {
    const move = {
      _tag: "MoveCard" as const,
      mutation: "mymove0001",
      id: "seedtodocard0",
      listId: "seeddone",
      pos: between(),
    }
    const result = yield* simulate(
      boardMachine,
      [
        BoardEvent.Received({ board: board() }),
        BoardEvent.Change({ write: move }),
        BoardEvent.Sent({ mutation: move.mutation }),
        BoardEvent.Received({ board: board({ applied: [move.mutation] }) }),
      ],
      { input: me },
    )
    expect(result.states.map((s) => s._tag)).toEqual([
      "Loading",
      "Synced",
      "Syncing",
      "Synced",
      "Synced",
    ])
    // Sent but not yet carried: still shown in its new list.
    expect(
      shown(result.states[3]!).cards.find((c) => c.id === move.id)?.listId,
    ).toBe("seeddone")
    // Carried: the overlay is gone, and the server's board (unchanged here) shows.
    const last = result.states[4]!
    expect(last._tag === "Synced" && last.pending).toEqual([])
  }),
)

it.effect(
  "after a cut, the writes not confirmed yet are sent again when it opens",
  () =>
    Effect.gen(function* () {
      const move = {
        _tag: "MoveCard" as const,
        mutation: "mymove0002",
        id: "seedtodocard0",
        listId: "seeddone",
        pos: between(),
      }
      const result = yield* simulate(
        boardMachine,
        [
          BoardEvent.Link({ status: "Open" }),
          BoardEvent.Received({ board: board() }),
          BoardEvent.Change({ write: move }),
          BoardEvent.Sent({ mutation: move.mutation }),
          BoardEvent.Link({ status: "Reconnecting" }),
          BoardEvent.Link({ status: "Open" }),
        ],
        { input: me },
      )
      expect(result.states.map((s) => s._tag)).toEqual([
        "Loading",
        "Loading",
        "Synced",
        "Syncing",
        "Synced",
        "Synced",
        "Syncing",
      ])
      const last = result.finalState
      expect(last._tag === "Syncing" && last.pending).toEqual([
        { write: move, sent: false },
      ])
    }),
)

it.effect("the status shows only while the board is not connected", () =>
  Effect.gen(function* () {
    const { scene } = yield* open()
    yield* scene.expect(role("heading", { name: "Board" })).toBeVisible
    yield* scene.expect(role("status")).toBeAbsent
  }).pipe(Effect.scoped),
)

it.effect("Synced means every write has been sent", () =>
  check(
    boardMachine,
    (state: BoardState) =>
      state._tag !== "Synced" || state.pending.every((p) => p.sent),
    { runs: 100, input: me },
  ),
)
