import { Effect, Random, Schedule, Schema } from "effect"

/** effect/ui's snake `domain/*` modules, unchanged in substance: plain data and functions. */

export const GRID_SIZE = 20
export const INITIAL_LENGTH = 3
export const POINTS_PER_APPLE = 10
export const MIN_INTERVAL = 80
export const BASE_INTERVAL = 150

export const Direction = Schema.Literals(["Up", "Down", "Left", "Right"])
export type Direction = typeof Direction.Type

const OPPOSITE: Record<Direction, Direction> = {
  Up: "Down",
  Down: "Up",
  Left: "Right",
  Right: "Left",
}
export const isOpposite = (a: Direction, b: Direction): boolean =>
  OPPOSITE[a] === b

export const Position = Schema.Struct({ x: Schema.Number, y: Schema.Number })
export type Position = typeof Position.Type
export const same = (a: Position, b: Position): boolean =>
  a.x === b.x && a.y === b.y

const wrap = (n: number): number =>
  n < 0 ? GRID_SIZE - 1 : n >= GRID_SIZE ? 0 : n

export const move = ({ x, y }: Position, direction: Direction): Position => {
  switch (direction) {
    case "Up":
      return { x, y: wrap(y - 1) }
    case "Down":
      return { x, y: wrap(y + 1) }
    case "Left":
      return { x: wrap(x - 1), y }
    case "Right":
      return { x: wrap(x + 1), y }
  }
}

export const Snake = Schema.NonEmptyArray(Position)
export type Snake = typeof Snake.Type

export const create = (start: Position): Snake => [
  start,
  ...Array.from({ length: INITIAL_LENGTH - 1 }, (_, i) => ({
    x: start.x - i - 1,
    y: start.y,
  })),
]

export const step = (
  snake: Snake,
  direction: Direction,
  grow: boolean,
): Snake => {
  const [head, ...tail] = snake
  return [move(head, direction), head, ...(grow ? tail : tail.slice(0, -1))]
}

export const hasCollision = ([head, ...tail]: Snake): boolean =>
  tail.some((segment) => same(head, segment))

export const contains = (snake: Snake, position: Position): boolean =>
  snake.some((segment) => same(segment, position))

/** A free cell for the next apple, from Effect's `Random` (seeded in tests). */
export const applePosition = (snake: Snake): Effect.Effect<Position> =>
  Effect.gen(function* () {
    const x = yield* Random.nextIntBetween(0, GRID_SIZE, { halfOpen: true })
    const y = yield* Random.nextIntBetween(0, GRID_SIZE, { halfOpen: true })
    if (contains(snake, { x, y }))
      return yield* Effect.fail("Collision" as const)
    return { x, y }
  }).pipe(Effect.retry(Schedule.forever), Effect.orDie)

export const tickInterval = (points: number): number =>
  Math.max(MIN_INTERVAL, BASE_INTERVAL - points)
