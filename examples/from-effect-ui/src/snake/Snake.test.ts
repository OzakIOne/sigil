import { assert, describe, it } from "@effect/vitest"
import { Effect, Random } from "effect"
import { Actor, simulate } from "sigil/machine"
import { TestClock } from "effect/testing"
import { check, role, Scene, text } from "sigil/test"
import { create, tickInterval } from "./domain.ts"
import {
  type Game,
  newGame,
  snake,
  snakeAt,
  SnakeEvent,
  SnakeState,
} from "./Snake.ts"
import { SnakeGame } from "./SnakeGame.ts"

const initialSnake = create({ x: 10, y: 10 })
const base: Game = newGame()
const playing = SnakeState.Playing({ game: base })
const notStarted = SnakeState.NotStarted({ game: base })

/** The states a path of events goes through, from `start` (effect/ui's `given`). */
const path = (
  start: SnakeState,
  events: ReadonlyArray<typeof SnakeEvent.Type>,
) => simulate(snake, events, { from: start })

/** A real actor from `start`, for the clock (effect/ui asserts the Subscription's key). */
const actorFrom = (start: SnakeState) => Actor.make(snakeAt(start))

const head = (state: SnakeState) => state.game.snake[0]

// effect/ui: SnakeGame.story.test.ts
describe("snake machine (Story)", () => {
  it.effect("starts NotStarted and places the first apple", () =>
    Effect.gen(function* () {
      const actor = yield* actorFrom(notStarted)
      yield* TestClock.adjust(0)
      const state = actor.state()
      assert.strictEqual(state._tag, "NotStarted")
      assert.deepStrictEqual(state.game.snake, initialSnake)
      // The task drew a free cell with the seeded Random.
      assert.notDeepEqual(state.game.apple, { x: 15, y: 15 })
    }).pipe(Effect.scoped, Random.withSeed("apple")),
  )

  it.effect("the clock ticks only while playing", () =>
    Effect.gen(function* () {
      const actor = yield* actorFrom(notStarted)
      yield* TestClock.adjust(1000)
      assert.deepStrictEqual(head(actor.state()), { x: 10, y: 10 })
      actor.send.Toggle()
      yield* TestClock.adjust(149)
      assert.deepStrictEqual(head(actor.state()), { x: 10, y: 10 })
      yield* TestClock.adjust(1)
      assert.deepStrictEqual(head(actor.state()), { x: 11, y: 10 })
      actor.send.Toggle()
      yield* TestClock.adjust(1000)
      assert.deepStrictEqual(head(actor.state()), { x: 11, y: 10 })
    }).pipe(Effect.scoped),
  )

  it.effect(
    "the clock speeds up as the score grows, down to the minimum interval",
    () =>
      Effect.gen(function* () {
        assert.strictEqual(tickInterval(30), 120)
        assert.strictEqual(tickInterval(500), 80)
        const actor = yield* actorFrom(
          SnakeState.Playing({ game: { ...base, points: 30 } }),
        )
        yield* TestClock.adjust(119)
        assert.deepStrictEqual(head(actor.state()), {
          x: 10,
          y: 10,
        })
        yield* TestClock.adjust(1)
        assert.deepStrictEqual(head(actor.state()), {
          x: 11,
          y: 10,
        })
      }).pipe(Effect.scoped),
  )

  it.effect(
    "a turn sets the next direction while playing, not while paused",
    () =>
      Effect.gen(function* () {
        const turn = SnakeEvent.Turn({ direction: "Up" })
        const played = yield* path(playing, [turn])
        assert.strictEqual(played.finalState.game.nextDirection, "Up")
        const paused = yield* path(SnakeState.Paused({ game: base }), [turn])
        assert.strictEqual(paused.finalState.game.nextDirection, "Right")
      }),
  )

  it.effect(
    "toggle starts, pauses and resumes; it does nothing on GameOver",
    () =>
      Effect.gen(function* () {
        const { states } = yield* path(notStarted, [
          SnakeEvent.Toggle,
          SnakeEvent.Toggle,
          SnakeEvent.Toggle,
        ])
        assert.deepStrictEqual(
          states.map((state) => state._tag),
          ["NotStarted", "Playing", "Paused", "Playing"],
        )
        const over = yield* path(SnakeState.GameOver({ game: base }), [
          SnakeEvent.Toggle,
        ])
        assert.strictEqual(over.finalState._tag, "GameOver")
      }),
  )

  it.effect(
    "restart resets the snake and the score, keeps the high score",
    () =>
      Effect.gen(function* () {
        const { finalState } = yield* path(
          SnakeState.Playing({
            game: { ...base, points: 100, highScore: 200 },
          }),
          [SnakeEvent.Restart],
        )
        assert.strictEqual(finalState._tag, "NotStarted")
        assert.strictEqual(finalState.game.points, 0)
        assert.strictEqual(finalState.game.highScore, 200)
        assert.strictEqual(finalState.game.direction, "Right")
      }),
  )

  it.effect(
    "a tick moves the snake one cell; it does nothing when not playing",
    () =>
      Effect.gen(function* () {
        const moved = yield* path(playing, [SnakeEvent.Tick])
        assert.deepStrictEqual(head(moved.finalState), { x: 11, y: 10 })
        const still = yield* path(notStarted, [SnakeEvent.Tick])
        assert.deepStrictEqual(still.finalState.game.snake, initialSnake)
      }),
  )

  it.effect(
    "eating an apple grows the snake, adds points and places a new apple",
    () =>
      Effect.gen(function* () {
        const { finalState } = yield* path(
          SnakeState.Playing({ game: { ...base, apple: { x: 11, y: 10 } } }),
          [SnakeEvent.Tick],
        )
        assert.strictEqual(
          finalState.game.snake.length,
          initialSnake.length + 1,
        )
        assert.strictEqual(finalState.game.points, 10)
        assert.notDeepEqual(finalState.game.apple, { x: 11, y: 10 })
      }),
  )

  // effect/ui's `Story.check`: Schema-generated message sequences.
  it.effect(
    "whatever the player does, the score is whole apples and the high score holds",
    () =>
      check(
        snake,
        (state) =>
          state.game.snake.length >= 3 &&
          state.game.points % 10 === 0 &&
          (state._tag !== "GameOver" ||
            state.game.highScore >= state.game.points),
        { runs: 100 },
      ),
  )
})

const prompt = (value: string) => text(value)

// effect/ui: SnakeGame.scene.test.ts (`scene.given(model)` → the start prop).
describe("SnakeGame (Scene)", () => {
  it.effect(
    "the initial view shows the heading, the scores, the prompt and the keys",
    () =>
      Effect.gen(function* () {
        const scene = yield* Scene.make(SnakeGame({ start: notStarted }))
        yield* scene.expect(role("heading", { name: "Snake Game" })).toBeVisible
        yield* scene.expect(text("Score: 0")).toBeVisible
        yield* scene.expect(text("High Score: 0")).toBeVisible
        yield* scene.expect(prompt("Press SPACE to start")).toBeVisible
        yield* scene.expect(text("Use ARROW KEYS or WASD to move")).toBeVisible
        yield* scene.expect(text("SPACE to pause/start")).toBeVisible
        yield* scene.expect(text("R to restart")).toBeVisible
        assert.strictEqual(document.title, "Snake | 0 pts")
      }).pipe(Effect.scoped),
  )

  it.effect("the prompt and the scores follow the state", () =>
    Effect.gen(function* () {
      const paused = yield* Scene.make(
        SnakeGame({ start: SnakeState.Paused({ game: base }) }),
      )
      yield* paused.expect(prompt("Paused - SPACE to continue")).toBeVisible
    }).pipe(
      Effect.scoped,
      Effect.andThen(
        Effect.gen(function* () {
          const over = yield* Scene.make(
            SnakeGame({
              start: SnakeState.GameOver({
                game: { ...base, points: 120, highScore: 200 },
              }),
            }),
          )
          yield* over.expect(prompt("Game Over - Press R to restart"))
            .toBeVisible
          yield* over.expect(text("Score: 120")).toBeVisible
          yield* over.expect(text("High Score: 200")).toBeVisible
        }).pipe(Effect.scoped),
      ),
    ),
  )

  it.effect("SPACE on the page starts the game", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(SnakeGame({ start: notStarted }))
      yield* scene.press(" ")
      yield* scene.expect(prompt("Playing - SPACE to pause")).toBeVisible
    }).pipe(Effect.scoped),
  )

  it.effect("an arrow key steers the snake to the apple", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(
        SnakeGame({
          start: SnakeState.Playing({
            game: { ...base, apple: { x: 10, y: 9 } },
          }),
        }),
      )
      yield* scene.press("ArrowUp")
      yield* scene.press("ArrowUp")
      yield* scene.advance(150)
      yield* scene.expect(text("Score: 10")).toBeVisible
    }).pipe(Effect.scoped),
  )

  it.effect("keys the game doesn't handle change nothing", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(SnakeGame({ start: playing }))
      yield* scene.press("Tab")
      yield* scene.press("R")
      yield* scene.press("Control+r")
      yield* scene.expect(prompt("Playing - SPACE to pause")).toBeVisible
    }).pipe(Effect.scoped),
  )
})

// effect/ui: SnakeGame.play.test.ts (the whole game, its clock on the TestClock).
describe("SnakeGame (Play)", () => {
  it.effect("steers to the apple, eats it and pauses", () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(SnakeGame({}))
      // The first apple is drawn at start; aim at wherever it is.
      const apple = scene.root.querySelector('[data-kind="apple"]')!
      const index = Array.from(apple.parentElement!.children).indexOf(apple)
      const target = { x: index % 20, y: Math.floor(index / 20) }
      yield* scene.press(" ")
      // Go to the apple's row, then right (or wrap) to it.
      const up = (10 - target.y + 20) % 20
      if (up > 0) {
        yield* scene.press("ArrowUp")
        yield* scene.advance(150 * up)
      }
      yield* scene.press("ArrowRight")
      const right = (target.x - 10 + 20) % 20
      yield* scene.advance(150 * right)
      yield* scene.expect(text("Score: 10")).toBeVisible
      yield* scene.press(" ")
      yield* scene.advance("10 seconds")
      yield* scene.expect(prompt("Paused - SPACE to continue")).toBeVisible
    }).pipe(Effect.scoped, Random.withSeed("e")),
  )
})
