import { Effect, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { HostEffects } from "sigil/render"
import {
  applePosition,
  create,
  Direction,
  hasCollision,
  isOpposite,
  move,
  POINTS_PER_APPLE,
  Position,
  same,
  Snake,
  step,
  tickInterval,
} from "./domain.ts"

/**
 * effect/ui's `SnakeGameLogic`: the game on every host, no host import but
 * `HostEffects` (the keys). effect/ui keeps one Model with a `gameState`
 * field and starts the clock with a Subscription keyed by the interval;
 * here the game states are the machine's states, the clock is `Playing`'s
 * `.timeout`, restarted by each tick (`reenter`) with the interval of the
 * new score, and the keys listen for the actor's whole life (`background`).
 */

export const Game = Schema.Struct({
  snake: Snake,
  apple: Position,
  direction: Direction,
  nextDirection: Direction,
  points: Schema.Number,
  highScore: Schema.Number,
})
export type Game = typeof Game.Type

export const SnakeState = State({
  NotStarted: { game: Game },
  Playing: { game: Game },
  Paused: { game: Game },
  GameOver: { game: Game },
})
export type SnakeState = typeof SnakeState.Type

// Named after what the player asks for, not the key, which differs by host.
export const SnakeEvent = Event({
  Tick: {},
  Turn: { direction: Direction },
  Toggle: {},
  Restart: {},
  ApplePlaced: { position: Position },
})

export const INITIAL_POSITION = { x: 10, y: 10 }

/** A new game keeps the high score and the apple until a new one is placed. */
export const newGame = (from?: Game): Game => ({
  snake: create(INITIAL_POSITION),
  apple: from?.apple ?? { x: 15, y: 15 },
  direction: "Right",
  nextDirection: "Right",
  points: 0,
  highScore: from?.highScore ?? 0,
})

export const GAME_STATE_TEXT: Record<SnakeState["_tag"], string> = {
  NotStarted: "Press SPACE to start",
  Playing: "Playing - SPACE to pause",
  Paused: "Paused - SPACE to continue",
  GameOver: "Game Over - Press R to restart",
}

/** A host's keys, from its names for the arrows and for the key that starts and pauses. */
export const keyTable = (
  keys: Record<Direction | "toggle", string>,
): Record<string, SnakeEvent> => ({
  ...Object.fromEntries(
    Direction.literals.flatMap((direction) =>
      [keys[direction], WASD[direction]].map((key) => [
        key,
        SnakeEvent.Turn({ direction }),
      ]),
    ),
  ),
  [keys.toggle]: SnakeEvent.Toggle,
  r: SnakeEvent.Restart,
})
type SnakeEvent = typeof SnakeEvent.Type

const WASD: Record<Direction, string> = {
  Up: "w",
  Down: "s",
  Left: "a",
  Right: "d",
}

const KEYS = keyTable({
  Up: "ArrowUp",
  Down: "ArrowDown",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  toggle: " ",
})

/** One tick: the snake moves, maybe eats (a new apple is drawn), maybe dies. */
const tick = (game: Game): Effect.Effect<SnakeState> => {
  const direction = isOpposite(game.direction, game.nextDirection)
    ? game.direction
    : game.nextDirection
  const eats = same(move(game.snake[0], direction), game.apple)
  const snake = step(game.snake, direction, eats)
  if (hasCollision(snake))
    return Effect.succeed(
      SnakeState.GameOver({
        game: { ...game, highScore: Math.max(game.points, game.highScore) },
      }),
    )
  const moved = {
    ...game,
    snake,
    direction,
    points: eats ? game.points + POINTS_PER_APPLE : game.points,
  }
  return eats
    ? Effect.map(applePosition(snake), (apple) =>
        SnakeState.Playing({ game: { ...moved, apple } }),
      )
    : Effect.succeed(SnakeState.Playing({ game: moved }))
}

/**
 * The machine from the state it starts in (effect/ui's `Story.given` and
 * `HtmlScene.given` set any Model on a running component; a machine's state
 * is only written by its transitions, so a test builds the machine from the
 * state it wants).
 */
export const snakeAt = (start: SnakeState) =>
  Machine.make({
    name: "snake",
    state: SnakeState,
    event: SnakeEvent,
    initial: start,
  })
    // effect/ui's `init` and `RequestedRestart` run `GenerateApplePosition`.
    .task(
      SnakeState.NotStarted,
      ({ state }) => applePosition(state.game.snake),
      {
        name: "place-apple",
        onSuccess: (position) => SnakeEvent.ApplePlaced({ position }),
      },
    )
    .on(SnakeState.NotStarted, SnakeEvent.ApplePlaced, ({ state, event }) =>
      SnakeState.NotStarted({ game: { ...state.game, apple: event.position } }),
    )
    .on(SnakeState.NotStarted, SnakeEvent.Toggle, ({ state }) =>
      SnakeState.Playing(state),
    )
    .on(SnakeState.Playing, SnakeEvent.Toggle, ({ state }) =>
      SnakeState.Paused(state),
    )
    .on(SnakeState.Paused, SnakeEvent.Toggle, ({ state }) =>
      SnakeState.Playing(state),
    )
    .on(SnakeState.Playing, SnakeEvent.Turn, ({ state, event }) =>
      SnakeState.Playing({
        game: { ...state.game, nextDirection: event.direction },
      }),
    )
    .on(
      [
        SnakeState.NotStarted,
        SnakeState.Playing,
        SnakeState.Paused,
        SnakeState.GameOver,
      ],
      SnakeEvent.Restart,
      ({ state }) => SnakeState.NotStarted({ game: newGame(state.game) }),
    )
    // The clock: one tick after the interval, restarted by each tick.
    .timeout(SnakeState.Playing, {
      duration: (state) => tickInterval(state.game.points),
      event: SnakeEvent.Tick,
    })
    .reenter(SnakeState.Playing, SnakeEvent.Tick, ({ state }) =>
      tick(state.game),
    )
    // The keys, for as long as the game is shown.
    .background(({ self }) =>
      Effect.gen(function* () {
        const host = yield* HostEffects
        // Handled (true) cancels the key's default, e.g. an arrow's scroll.
        yield* host.keys((press) => {
          if (press.ctrl) return false
          const event = KEYS[press.key]
          if (event === undefined) return false
          self.client.send(event)
          return true
        })
        return yield* Effect.never
      }),
    )

export const snake = snakeAt(SnakeState.NotStarted({ game: newGame() }))
