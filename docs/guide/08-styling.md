# Styling

sigil styles with `@sigil/style`, built on [yumcss](https://github.com/astahmer/yumcss). An app writes its
**design system** once, as a typed **preset**, and every host draws from it:

- **Typed tokens.** A property takes the preset's tokens only: an off-palette color, a spacing step that does
  not exist or an unlisted property is a compile error.
- **Build-time atomic CSS, no runtime on the web.** Each `css.class(...)` call becomes a string literal; its rules
  go to one stylesheet, one rule per (condition, property, value), shared by the whole app.
- **The same styles on every host.** A **portable style** (`$frame`, `$layout`, `$text`) is atomic CSS in the
  browser, props in a terminal, a style object in React Native and draw calls on a 2D canvas.

The details, sizes and limits are in [styling.md](../styling.md).

## Setup

The design system is a module named `design` (or `css`) that exports its css instance:

```ts
// src/design.ts
import { createCss, define, presetConditions } from "@sigil/style"

export const preset = define.preset(define.theme({ config: {}, tokens }), {
  strict: true,
  conditions: { ...presetConditions, _dark: "[data-theme=dark] &" },
  properties: { display: true, padding: { $tokens: "spacing" } },
})
export const css = createCss(preset)

// vite.config.ts
export default defineConfig({ plugins: [sigil({ style: css })] })
```

`sigil({ style: css })` compiles every static `css.class` call imported from that module and adds the
stylesheet to the page: no CSS import, no other plugin. The examples share one design system, `@sigil/design`.

## Typed styles in the builder

`css.class(...)` returns a class string, so it goes where a `class` goes. Its keys and values are checked against
the preset: `backgroundColor` takes a role such as `ok` or `warn`, `paddingInline` a spacing token.

```ts snippets/styling.test.ts
const badge = {
  paddingInline: "sm",
  borderRadius: "full",
  fontSize: "caption",
} as const
const styles = {
  live: css.class(badge, { backgroundColor: "ok" }),
  paused: css.class(badge, { backgroundColor: "warn" }),
}
```

Arguments merge left to right, so shared declarations live in a plain object of the same module. At build time
each call becomes a string literal and its rules go to one stylesheet; nothing of yumcss is left in the bundle.

## Reactive classes

A reactive `class` picks between classes that were compiled ahead of time. The binding updates one attribute.

```ts snippets/styling.test.ts
    return h.button(
      {
        class: () => (toggle.matches("Live") ? styles.live : styles.paused),
        onClick: () => toggle.send.Toggle(),
      },
      "toggle",
    )
```

Build the class names once, outside the accessor, and choose in the accessor: a value computed at runtime
(`css.class({ color: userInput })`) has no rule in the stylesheet.

A base class and the ones a state adds go in a list. Falsy entries (`false`, `null`, `undefined`, `""`) are
dropped, and each accessor is its own binding: when its source changes, that entry alone runs again before the
attribute is written. It works the same in `h` and JSX, on the DOM and the tree host, and server HTML hydrates
without a rewrite:

```ts snippets/styling.test.ts
  h.td(
    { class: [cells.num, () => props.change() > 0 && cells.up] },
    () => `${props.change()}`,
  )
```

## Only the design system type-checks

```ts snippets/styling.test.ts
css.class({ color: "muted", padding: "lg" })
// @ts-expect-error `color` takes a role (`text`, `muted`, `brand`…), not a hex
css.class({ color: "#ff0000" })
// @ts-expect-error `padding` takes a spacing token
css.class({ padding: "13px" })
// @ts-expect-error `float` is not in the preset
css.class({ float: "left" })
```

## One style, every host

A style written in the design vocabulary is drawn by every **style backend**, from the same tokens: atomic
classes on the web, cells and named colors in a terminal (`terminalStyle`), unitless numbers in React Native
(`nativeStyle`), yumcss's canvas paint format on a 2D canvas (`canvasStyle`).

```ts snippets/styling.test.ts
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
```

Spread a terminal result into `t.box` / `t.text` props (`t.box({ ...box(card), title: "CPU" }, …)`) and pass a
native one to `style` (`<View style={native(card)} />`). On a canvas, build boxes and text runs and draw them:
`drawCanvas(context, canvas.box(card, canvas.text(ok, "ok")))`; this styles drawing only, sigil has no canvas host
for views. A condition such as `_dark` is a selector on the web; the other backends decide it with a function
(`conditions: { dark: () => scheme === "dark" }`). A declaration a host cannot draw (a shadow in a terminal, a
gradient in React Native or on the canvas) throws instead of being dropped.
