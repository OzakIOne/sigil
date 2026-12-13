# Styling

sigil's styling is `@sigil/style`, built on [yumcss](https://github.com/astahmer/yumcss). An app writes its
**design system** once, as a typed **preset**, and every host draws from it. The guide page is
[08-styling](guide/08-styling.md).

## What you get

| Benefit                  | How                                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typed tokens             | Every property takes the preset's tokens only. An off-palette color, an unknown spacing step or a property the preset does not list does not compile.                        |
| Theme by token           | Web color properties take **roles** (`text`, `panel`, `ok`); the dark theme switches the roles, not the components.                                                          |
| Build-time atomic CSS    | `sigil({ style: css })` turns each static `css.class(...)` into a string literal and writes one rule per (condition, property, value) to one stylesheet.                     |
| No runtime on the web    | No yumcss in the bundles (no `yumcss` string in any example's `dist/*.js`); classes are plain strings, and a reactive `class` swaps one attribute.                           |
| No setup                 | The plugin is `@sigil/vite`'s: no CSS import, no second plugin, no PostCSS.                                                                                                  |
| One style, every host    | A **portable style** (`$frame`, `$layout`, `$text`) is atomic CSS on the web, `@sigil/terminal` props in a terminal, a React Native style object, draw calls on a 2D canvas. |
| Nothing silently dropped | A declaration a host cannot draw (a shadow in a terminal, a gradient in React Native or on a canvas, a condition it cannot decide) throws.                                   |
| Testable without a build | Without the plugin (vitest), `css.class` computes the same class at runtime, so DOM tests see the real class names.                                                          |

## The packages

| Package                 | What                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `@sigil/style`          | `define` and `presetConditions` (yumcss) to write a preset; `createCss(preset)`, the css instance; types `WebStyle`, `PortableStyle` |
| `@sigil/style/terminal` | `terminalStyle(preset, { colors, conditions })` → `{ box, text }`: the terminal style backend                                        |
| `@sigil/style/native`   | `nativeStyle(preset, { conditions })`: the React Native style backend                                                                |
| `@sigil/style/canvas`   | `canvasStyle(preset, { conditions })` → `{ paint, box, text }` and `drawCanvas(context, node)`: the canvas style backend             |
| `@sigil/style/vite`     | `stylePlugin(css)`, which `sigil({ style: css })` from `@sigil/vite` adds                                                            |
| `@sigil/design`         | the examples' design system: `preset`, `css`, and `box` / `text` for the terminal example                                            |

## Setup

An app's design system is a module named `design` or `css` (`src/design.ts`, `@acme/design`) that exports the css
instance; the build finds the calls to compile through imports of that module. Then:

```ts
export default defineConfig({ plugins: [sigil({ style: css })] })
```

`yumcss` is `@sigil/style`'s dependency at the exact npm version `0.2.0` (the first with `yumcss/canvas`);
`pnpm-workspace.yaml` exempts that version from the minimum release age. The package ships only `dist`, so
yumcss's `yumcss` export condition (which points at `src/*.ts`) is not set anywhere. `oxc-parser@0.148.0`, yumcss's pinned optional peer, parses sources for
extraction.

## The examples' preset

`packages/design/src/index.ts` is built with `define.tokens`, `defineSemanticTokens` and `define.preset`:

| Group                                 | Tokens                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `colors`                              | a raw palette, `$gray-50` … `$cyan-400`; web components use roles, portable styles use these                                                   |
| `semantic`                            | roles: `surface`, `panel`, `control`, `line`, `edge`, `text`, `muted`, `accent`, `brand`, `up`, `down`, `scrim`, `ok`, `warn`, `error`, `info` |
| `spacing`                             | `xs` 4px, `sm` 8, `md` 12, `lg` 16, `xl` 24, `2xl` 40                                                                                          |
| `sizes`, `positions`                  | `full`, `page`, `prose`, `narrow`, `dialog`, `sidebar`, `bar`; `edge`, `third`, `half`                                                         |
| `radii`, `borderWidths`               | `none` … `full`; `none`, `hairline`, `thick`                                                                                                   |
| `fontSizes`, `fontWeights`, `shadows` | `caption` … `display`; `thin` … `strong`; `raised`, `overlay`                                                                                  |

The roles switch under `[data-theme=dark]` (the dashboard sets it on `<html>`). A property is usable only if the
preset lists it. `true` allows its CSS keywords (`display: "flex"`); a value with a unit must be a token or an
entry of an intent-named map (`flex: "fill"`, `gridTemplateColumns: "sidebar"`, `transition: "quick"`). Body
defaults (font, colors, `margin: 0`) are the preset's `globals`.

## On the web: the builder, JSX, React and effect/ui

A sigil `class` prop takes a string or an accessor of a string, and `css.class({ … })` returns a string, so no
binding is needed: the builder, JSX, React's `className` and effect/ui's `.class(...)` take it as is.

```ts
const styles = {
  card: css.class({ backgroundColor: "panel", borderRadius: "lg", padding: "lg" }),
  up: css.class(cell, { textAlign: "right", color: "up" }),
}
h.section({ class: styles.card }, …)                                  // todos, dashboard
<div class={styles.split}>                                            // notes (JSX)
<button className={button} {...normalizeProps(dialog.trigger())}>     // react-kit
spread(h.button.key(section).class(styles.tab), tabs.trigger(section)()) // effect-ui-kit
```

Part states are selectors on the class, so machines stay unaware of styling:
`"&[data-state=active]": { borderBottomColor: "accent" }`, `"&[aria-current=page]": { … }`. Classes that tests
select keep a semantic name next to the atoms: `` `new-todo ${css.class(field)}` ``.

A reactive class picks between classes compiled once, at module level:

```ts
const badges = { Live: css.class(badge, { backgroundColor: "ok" }), Paused: css.class(badge, { … }), … }
h.span({ class: () => badges[status()] }, …)
<div class={() => (pending() ? styles.progressActive : styles.progress)} />
```

## Every host: portable styles

yumcss's design vocabulary describes a box (`$frame`: `pad`, `padX`, `border`, `corners`, `fill`…), how it lays
out its children (`$layout`: `flow`, `gap`, `align`…) and its text (`$text`: `color`, `weight`, `size`…), with
palette colors. A style written only with these modules, also inside conditions, is a **portable style**
(`PortableStyle<typeof preset>`), and every style backend resolves it against the same tokens:

| Host                    | Backend                        | `{ $frame: { border: "$cyan-400", corners: "md", pad: "sm" }, $layout: { flow: "stackX", gap: "sm" } }`                                                                                |
| ----------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| web (sigil DOM, React…) | `css.class`, compiled by Vite  | 6 atomic classes: `border:1px solid #22d3ee`, `border-radius:6px`, `padding:8px`, `display:flex`, `flex-direction:row`, `gap:8px`                                                      |
| terminal                | `terminalStyle(preset, …).box` | `{ border: "round", borderColor: "cyan", paddingY: 1, paddingX: 1, direction: "row", gap: 1 }`                                                                                         |
| React Native            | `nativeStyle(preset)`          | `{ borderRadius: 6, borderWidth: 1, borderStyle: "solid", borderColor: "#22d3ee", padding: 8, display: "flex", flexDirection: "row", gap: 8 }`                                         |
| 2D canvas               | `canvasStyle(preset).paint`    | `{ radius: [6, 6, 6, 6], borderWidth: 1, borderStyle: "solid", borderColor: "#22d3ee", layout: { display: "flex", flexDirection: "row", rowGap: 8, columnGap: 8, paddingTop: 8, … } }` |

Conditions: on the web `_dark` is its selector (`[data-theme=dark] &`); a terminal or native backend takes a
function per condition (`conditions: { dark: () => scheme === "dark" }`) and throws on a condition it was not
given.

**The terminal** (`@sigil/style/terminal`) lowers through yumcss's `createDesignObjectCss` and
`createObjectBackend` with sigil's own conversion, because `yumcss/opentui` targets OpenTUI's props, not
`@sigil/terminal`'s (it emits hex colors, a boolean `border` and one cell size for both axes). The app maps each
palette color it draws to one of the terminal's nine named colors; the map is typed by the palette. A cell is
about 8px wide and 16px tall: `padding`, `paddingInline` → `paddingX` (÷8px), `paddingBlock` → `paddingY`
(÷16px), `gap`, `width`, `flexDirection` → `direction`, `border` → `borderColor` (with `single` lines unless
`corners` makes them `round`), `color` / `backgroundColor`, `fontWeight ≥ 600` → `bold`. A box refuses text
props and a text run refuses box props; anything else throws. Reactive states (`inverse`, `dim`) stay plain
props. `node examples/terminal/src/main.ts --once` prints the terminal example.

**React Native** (`@sigil/style/native`) uses yumcss's React Native backend (`createRnBackend`) after splitting
what the design vocabulary emits and that backend refuses: `border: 1px solid …` into `borderWidth`,
`borderStyle`, `borderColor`; `paddingInline` / `paddingBlock` into `paddingHorizontal` / `paddingVertical`.
`background` (a gradient fill) throws, as do the properties yumcss marks unsupported (`boxShadow`, `cursor`,
`backdropFilter`, grid templates…).

**A 2D canvas** (`@sigil/style/canvas`) lowers through yumcss's canvas backend (`createDesignCss` from
`yumcss/canvas`) to its **canvas paint format** (`CanvasPaintStyle`): pixel numbers, colors, four corner radii,
the layout apart under `layout`. yumcss draws nothing itself; a canvas library reads the format through a
**canvas adapter**. sigil's is `canvas2d` (id `sigil-2d`, made with yumcss's `defineCanvasAdapter`), read by a
small painter on a `CanvasRenderingContext2D`:

```ts
const canvas = canvasStyle(preset, { conditions: { dark: () => scheme === "dark" } })
const rect = drawCanvas(context, canvas.box(card, canvas.text(label, "ok")), { x: 0, y: 0 })
```

`box(style, ...children)` and `text(style, content)` resolve and check a style when they are called;
`drawCanvas` measures (`measureText`), lays out and paints, and returns the rect it drew. What it draws: a color
background over the border box, a solid border as the ring between the border box and the padding box (inner
radii are the radii less the width), circular corner radii, one line of text (color, size, weight, style, family,
line height; CSS's 16px, 400, `sans-serif` and a `normal` line of 1.2 × the size by default, centered in its
line), and boxes laid out in a row or a column (`$layout.flow`) with their gap and padding, children stretched
across unless sized (`$frame.w` / `h`, content-box pixels). The adapter marks every other paint feature
unsupported, so yumcss throws before drawing (`yumcss/canvas/sigil-2d: linear-gradient is not supported by
sigil-2d (background)`): gradients, shadows, outlines, opacity, `_hover` / `_active`, letter spacing, text
transforms, decorations, wrapping and truncation. Within `text` and `layout` the painter throws on `textAlign`
and on layout keys other than the ones above (`$layout.align` → `layout.alignItems is not drawn`). A box refuses
text props (canvas text does not inherit) and a text run refuses `flow` and `gap`. What the paint format cannot
carry (`$frame.blurBg`, a grid flow) throws in yumcss's backend. None of these is a type error: yumcss types a
canvas style as any portable style.

This styles canvas drawing; it is not a view host. sigil has no canvas host: no components, signals or events
on a canvas, and the app calls `drawCanvas` again (after clearing) to redraw, for example when the theme changes.

## What the tests prove

`packages/style/test/style.test.tsx` draws one card and label (`packages/style/test/app`) on every host:

- **web**: Vite builds the app with `sigil({ style: css })`; each call is the literal class the runtime computes,
  the bundle has no `yumcss`, the stylesheet has exactly the expected rules (the dark one under
  `[data-theme=dark]`), and the built app run by sigil's DOM host gives each element its class;
- **terminal**: the painted lines and the SGR codes (white bold under `dark`);
- **React Native**: react-native-web draws the style objects in a React tree, the theme being a sigil machine's
  state read through `@sigil/react`'s `useSignal`; toggling it recolors the label;
- **canvas**: the paint format, and `drawCanvas`'s calls on a recording 2D context (happy-dom has no canvas
  without node-canvas): the border ring and its inner radii, the label's font and color, white under `dark`, a
  column's gap and stretch;
- what a host cannot draw throws, on each backend.

`pnpm browser:style` (`bench/style-check.ts`) checks the same app's computed styles in Chrome, dark theme
included; draws its card and label on a canvas (`app/canvas.ts`) and reads the pixels: the cyan border, the corner
the radius leaves empty, no background in the padding, the label's fully covered pixels all `#0f1115`, and all
white under `dark`; and checks the built notes example's. `forbidden/` holds the type errors: a raw hex where a role goes, a
property outside the preset, a role in a portable style, a CSS property in a terminal style, a terminal color
map naming a color the palette lacks, and the preset passed to `sigil({ style })` instead of the css instance.

## Build time vs runtime

| When     | What                                                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| build    | each static `css.class` becomes a string literal; one rule per (condition, property, value); only used tokens become `:root` variables |
| runtime  | nothing from yumcss in the web bundles; classes are plain strings                                                                      |
| tests    | vitest runs without the plugin: `css.class` hashes the same object to the same class at runtime, and no CSS is needed                  |
| terminal | `terminalStyle` resolves styles when the view is built (Node has no build step)                                                        |
| native   | `nativeStyle` resolves styles at runtime, in render                                                                                    |
| canvas   | `canvasStyle` resolves styles when `box` / `text` are called; yumcss is in the bundle that draws                                       |

## Size

The stylesheet from `pnpm build`, raw / gzip kB, measured 2026-12-10 (the builds are byte-identical since). The
bundle sizes are in [performance.md](performance.md#bundle-size-gzip-all-chunks).

| Example       | CSS         |
| ------------- | ----------- |
| todos         | 3.50 / 1.28 |
| dashboard     | 4.45 / 1.50 |
| notes         | 4.77 / 1.59 |
| react-kit     | 3.46 / 1.18 |
| effect-ui-kit | 3.58 / 1.19 |

For apps this small the stylesheet is mostly fixed cost: each token is its own `:root { … }` rule, roles add a
variable indirection, the dark theme ships in every app, and the sheet is not minified. The JS carries the
hashed class strings. Atomic CSS pays off as an app grows, because rules are shared, not repeated.

## Limitations

- **The build compiles a call only when its styles are literals or constants of the calling module that nothing
  else reads.** An exported style object, or one also passed to `box(...)`, stays a runtime call whose class has
  no rule. A style drawn on the web and on another host is written in the web module and again in the other
  host's (the test app's `main.ts` and `styles.ts`); the tests check both give the same class.
- Portable styles take palette colors, not roles: yumcss's design vocabulary skips theme-bound tokens, so a
  portable style follows the theme with a condition (`_dark: { $text: { color: "$white" } }`).
- The canvas painter is small: one line per text run (no wrapping, measured with the context's `measureText`),
  rows and columns packed at the start, no hit testing or pointer states, no clearing (the app clears before
  redrawing). It is checked in Chrome only; there is no canvas view host.
- yumcss's `react-strict-dom` backend (StyleX-compatible classes on the web, React Native styles on native) is
  not wired: it needs React Strict DOM and its StyleX build, which no example uses.
- React Native is checked with react-native-web, not on a device.
- Every app's stylesheet is named `index-0DXFPFAQ.css` although the contents differ: the plugin writes the sheet
  after Vite hashed the asset, so the hash does not bust caches. The sheet also skips Vite's CSS minifier.
- The dev server does not watch the design system's module: after changing the preset, restart `vite`.
- Values outside the scales need a token, a map entry, or `$raw` (used once: the todos `toggle-all` offset).
- `css.class` with a value only known at runtime compiles to a class with no rule.
