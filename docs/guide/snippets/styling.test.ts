import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { css, preset } from "@sigil/design"
import { box, text } from "@sigil/design/terminal"
import { canvasStyle } from "@sigil/style/canvas"
import { nativeStyle } from "@sigil/style/native"
import { h, render } from "sigil/dom"
import { component } from "sigil/render"
import { Event, Machine, State, useMachine } from "sigil/machine"

const FeedState = State({ Paused: {}, Live: {} })
const FeedEvent = Event({ Toggle: {} })
const feed = Machine.make({
  name: "feed",
  state: FeedState,
  event: FeedEvent,
  initial: FeedState.Paused,
})
  .on(FeedState.Paused, FeedEvent.Toggle, () => FeedState.Live)
  .on(FeedState.Live, FeedEvent.Toggle, () => FeedState.Paused)

const badge = {
  paddingInline: "sm",
  borderRadius: "full",
  fontSize: "caption",
} as const
const styles = {
  live: css.class(badge, { backgroundColor: "ok" }),
  paused: css.class(badge, { backgroundColor: "warn" }),
}

const Toggle = component(() =>
  Effect.gen(function* () {
    const toggle = yield* useMachine(feed)
    return h.button(
      {
        class: () => (toggle.matches("Live") ? styles.live : styles.paused),
        onClick: () => toggle.send.Toggle(),
      },
      "toggle",
    )
  }),
)

it.effect("typed styles in the builder, picked by a reactive class", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Toggle(), container)
    const button = container.querySelector("button")!
    button.click()

    expect(button.className).toBe(styles.live)
    expect(styles.live).not.toBe(styles.paused)
  }).pipe(Effect.scoped),
)

const cells = {
  num: css.class({ fontFamily: "mono" }),
  up: css.class({ color: "ok" }),
}

const Change = component((props: { readonly change: () => number }) =>
  h.td(
    { class: [cells.num, () => props.change() > 0 && cells.up] },
    () => `${props.change()}`,
  ),
)

it.effect("a class list: falsy entries dropped, each accessor its own", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    yield* render(Change({ change: () => 2 }), container)
    expect(container.querySelector("td")!.className).toBe(
      `${cells.num} ${cells.up}`,
    )
  }).pipe(Effect.scoped),
)

it("the preset rejects values outside the design system", () => {
  css.class({ color: "muted", padding: "lg" })
  // @ts-expect-error `color` takes a role (`text`, `muted`, `brand`…), not a hex
  css.class({ color: "#ff0000" })
  // @ts-expect-error `padding` takes a spacing token
  css.class({ padding: "13px" })
  // @ts-expect-error `float` is not in the preset
  css.class({ float: "left" })
})

it("one style, drawn by every host", () => {
  const card = {
    $frame: { border: "$cyan-400", corners: "md", padX: "sm" },
    $layout: { flow: "stackX", gap: "sm" },
  } as const
  const ok = { $text: { color: "$green-400", weight: "strong" } } as const

  // The web: one atomic class per declaration, a string literal after the build.
  expect(css.class(card).split(" ")).toHaveLength(6)
  // A terminal: cells and named colors.
  expect(box(card)).toEqual({
    border: "round",
    borderColor: "cyan",
    paddingX: 1,
    direction: "row",
    gap: 1,
  })
  expect(text(ok)).toEqual({ color: "green", bold: true })
  // React Native: unitless numbers.
  expect(nativeStyle(preset)(card)).toEqual({
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#22d3ee",
    paddingHorizontal: 8,
    display: "flex",
    flexDirection: "row",
    gap: 8,
  })
  // A canvas: yumcss's canvas paint format, which `drawCanvas` draws.
  expect(canvasStyle(preset).paint(card)).toEqual({
    radius: [6, 6, 6, 6],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#22d3ee",
    layout: {
      display: "flex",
      flexDirection: "row",
      rowGap: 8,
      columnGap: 8,
      paddingLeft: 8,
      paddingRight: 8,
    },
  })
})
