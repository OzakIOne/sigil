import { css } from "@sigil/design"
import { Effect } from "effect"
import { h } from "sigil/dom"
import { component, For } from "sigil/render"
import { useMachine } from "sigil/machine"
import { useTitle } from "../head.ts"
import { styles } from "../styles.ts"
import { contains, GRID_SIZE, same } from "./domain.ts"
import {
  GAME_STATE_TEXT,
  type Game,
  snake,
  snakeAt,
  SnakeState,
} from "./Snake.ts"

// The design system has no 18px size token: `$raw` is its escape hatch.
const square = { $raw: { width: "18px", height: "18px" } } as const
const cellStyles = {
  head: css.class(square, { backgroundColor: "up" }),
  body: css.class(square, { backgroundColor: "ok" }),
  apple: css.class(square, { backgroundColor: "down" }),
  empty: css.class(square, { backgroundColor: "control" }),
}

const grid = css.class({
  display: "grid",
  borderWidth: "thick",
  borderStyle: "solid",
  borderColor: "edge",
  $raw: { gridTemplateColumns: `repeat(${GRID_SIZE}, 18px)` },
})

type Kind = keyof typeof cellStyles

const kindOf = (game: Game, x: number, y: number): Kind => {
  const at = { x, y }
  if (same(at, game.snake[0])) return "head"
  if (contains(game.snake, at)) return "body"
  if (same(at, game.apple)) return "apple"
  return "empty"
}

const cells = (game: Game) =>
  Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, id) => ({
    id,
    kind: kindOf(game, id % GRID_SIZE, Math.floor(id / GRID_SIZE)),
  }))

/** The game page. `start` is the state it starts in (a new game by default). */
export const SnakeGame = component((props: { readonly start?: SnakeState }) =>
  Effect.gen(function* () {
    const game = yield* useMachine(
      props.start === undefined ? snake : snakeAt(props.start),
    )
    const points = game.select((state) => state.game.points)
    const highScore = game.select((state) => state.game.highScore)
    const prompt = game.select((state) => GAME_STATE_TEXT[state._tag])
    // A cell's class is read from a projection: a tick rewrites the few
    // cells whose kind changed, not the 400.
    const board = game.project((state) => cells(state.game))
    useTitle(() => `Snake | ${points()} pts`)
    return h.div(
      { class: styles.page },
      h.h1({ class: styles.title }, "Snake Game"),
      h.div(
        { class: styles.row },
        h.p(() => `Score: ${points()}`),
        h.p(() => `High Score: ${highScore()}`),
      ),
      h.p(prompt),
      h.div(
        { class: grid, role: "img", "aria-label": "Board" },
        For({
          each: board,
          children: (cell) =>
            h.div({
              class: () => cellStyles[cell.kind],
              "data-kind": () => cell.kind,
            }),
        }),
      ),
      h.div(
        { class: styles.muted },
        h.p("Use ARROW KEYS or WASD to move"),
        h.p("SPACE to pause/start"),
        h.p("R to restart"),
      ),
    )
  }),
)
