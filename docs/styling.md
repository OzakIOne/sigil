# Styling with yumcss

Every example is styled with [yumcss](https://github.com/astahmer/yumcss): style objects typed against a design
system, compiled to atomic CSS at build time, with backends for other hosts. sigil's design system is the
`@sigil/design` package. The guide page is [08-styling](guide/08-styling.md).

## How it fits

A sigil `class` prop takes a string or an accessor of a string, and `css.class({ … })` returns a string. So
yumcss needs no binding: the builder, JSX, React's `className` and effect/ui's `.class(...)` all take its output
as is. The Vite plugin rewrites each static call to a string literal and writes the rules to one stylesheet.

## Setup

- **Install.** `packages/design` depends on `"yumcss": "github:astahmer/yumcss#e0a6d55…&path:/packages/yumcss"`,
  a pinned commit (npm only has a `0.0.0` placeholder). pnpm packs a git dependency like a publish, so it runs
  yumcss's `prepack` (tsdown) at install; `pnpm-workspace.yaml` allows that one build in `allowBuilds`. The
  packed package keeps only `files: ["dist"]`, so its `yumcss` export condition, which points at `src/*.ts`,
  points at files that are not installed: neither `@sigil/vite` nor `tsconfig.json` sets that condition, and
  apps use the built `dist`. `oxc-parser@0.148.0` (yumcss's pinned optional peer) parses sources for extraction.
- **Build.** `@sigil/design/vite` exports `design()`, which is `yumcssExtractVite(preset)`:
  ```ts
  export default defineConfig({ plugins: [sigil(), design()] })
  ```
  The plugin finds calls through imports whose module name ends in `css` or `design`, so `@sigil/design`
  matches. It also adds the `yumcss:css` stylesheet import; apps import no CSS file.

## The preset

`packages/design/src/index.ts` is the design system, built with `define.tokens`, `defineSemanticTokens` and
`define.preset`:

| Group                                 | Tokens                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `colors`                              | a raw palette, `$gray-50` … `$cyan-400`; components never use it directly                                                                      |
| `semantic`                            | roles: `surface`, `panel`, `control`, `line`, `edge`, `text`, `muted`, `accent`, `brand`, `up`, `down`, `scrim`, `ok`, `warn`, `error`, `info` |
| `spacing`                             | `xs` 4px, `sm` 8, `md` 12, `lg` 16, `xl` 24, `2xl` 40                                                                                          |
| `sizes`, `positions`                  | `full`, `page`, `prose`, `narrow`, `dialog`, `sidebar`, `bar`; `edge`, `third`, `half`                                                         |
| `radii`, `borderWidths`               | `none` … `full`; `none`, `hairline`, `thick`                                                                                                   |
| `fontSizes`, `fontWeights`, `shadows` | `caption` … `display`; `thin` … `strong`; `raised`, `overlay`                                                                                  |

Color properties take **roles**, so no example can use an off-palette color, and the dark theme is a token
change: the roles switch under `[data-theme=dark]` (the dashboard sets it on `<html>`). A property is usable only
if the preset lists it. `true` allows its CSS keywords (`display: "flex"`); a value with a unit must be a token
or an entry of an intent-named map (`flex: "fill"`, `gridTemplateColumns: "sidebar"`, `transition: "quick"`).
Body defaults (font, colors, `margin: 0`) are the preset's `globals`.

## In the builder, JSX, React and effect/ui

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

## Reactive class bindings

```ts
const badges = { Live: css.class(badge, { backgroundColor: "ok" }), Paused: css.class(badge, { … }), … }
h.span({ class: () => badges[status()] }, …)
h.td({ class: () => (quote.change() > 0 ? styles.up : quote.change() < 0 ? styles.down : styles.num) }, …)
<div class={() => (pending() ? styles.progressActive : styles.progress)} />
```

Compile every variant once, at module level, and pick in the accessor. The binding rewrites one `class`
attribute; no CSS is generated at runtime.

## Build time vs runtime

| When     | What                                                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| build    | each static `css.class` becomes a string literal; one rule per (condition, property, value); only used tokens become `:root` variables |
| runtime  | nothing from yumcss in the bundles (no `yumcss` string in any `dist/*.js`); classes are plain strings                                  |
| tests    | vitest runs without the plugin: `css.class` hashes the same object to the same class at runtime, and no CSS is needed                  |
| terminal | `@sigil/design/terminal` resolves styles at runtime when the view is built (no build step in Node)                                     |

## Cross-platform: the terminal

`yumcss/opentui` does not fit `@sigil/terminal`: it emits hex colors (the terminal host takes nine ANSI color
names), a boolean `border` (the host takes a line style: `single`, `round`…), and one `cellSize` for both axes
(a cell is about 8px wide and 16px tall). Its building blocks do fit: `@sigil/design/terminal` passes the
preset to yumcss's `createDesignObjectCss` with `createObjectBackend` and a `convert` of a dozen cases:
`paddingInline` → `paddingX` (÷8px), `paddingBlock` → `paddingY` (÷16px), `gap`, `flexDirection` →
`direction`, `color` / `backgroundColor` → an ANSI name from a palette table, `fontWeight ≥ 600` → `bold`,
`borderRadius` → `round` (or `single` for `none`), `border` → `borderColor`. Anything else throws.

```ts
const frame = box({ $frame: { border: "$cyan-400", corners: "md", padX: "sm" } })
t.box({ ...frame, title: "sigil · terminal" }, …)
```

The terminal output is unchanged (`node examples/terminal/src/main.ts --once`). The design vocabulary reads raw
palette tokens, not roles, so a terminal style cannot follow the dark theme; reactive states (`inverse`, `dim`)
stay plain props because CSS has no equivalent.

## Size

`pnpm build`, raw / gzip kB, before (hand-written `styles.css`) → after, measured 2026-12-10 when the design
system replaced the hand-written CSS. The JS columns are of that date, before app state moved to machines; the
current bundle sizes are in [performance.md](performance.md#bundle-size-gzip-all-chunks).

| Example       | CSS                       | JS (entry)                      |
| ------------- | ------------------------- | ------------------------------- |
| todos         | 1.13 / 0.55 → 3.50 / 1.28 | 138.93 / 47.26 → 139.77 / 47.75 |
| dashboard     | 1.17 / 0.57 → 4.45 / 1.50 | 64.62 / 23.00 → 65.81 / 23.51   |
| notes         | 1.10 / 0.58 → 4.77 / 1.59 | 133.95 / 45.99 → 134.97 / 46.60 |
| react-kit     | 0.54 / 0.34 → 3.46 / 1.18 | 268.01 / 85.34 → 268.49 / 85.65 |
| effect-ui-kit | 0.47 / 0.31 → 3.58 / 1.19 | 241.25 / 83.60 → 241.83 / 83.98 |

For apps this small atomic CSS costs more than it saves: each token is its own `:root { … }` rule, roles add a
variable indirection, the dark theme ships in every app, and the sheet is not minified. JS grows by 0.3–0.6 kB
gzip, the hashed class strings. Atomic CSS pays off as an app grows, because rules are shared, not repeated.

## Limitations

- The `yumcss` source condition is unusable with a git dependency (see Setup); a local `link:` to a checkout
  would allow it, at the cost of a path outside the repo.
- Every app's stylesheet is named `index-0DXFPFAQ.css` although the contents differ: the plugin writes the sheet
  after Vite hashed the asset, so the hash does not bust caches. The sheet also skips Vite's CSS minifier.
- The dev server does not watch `@sigil/design`: after changing the preset, restart `vite`.
- Values outside the scales need a token, a map entry, or `$raw` (used once: the todos `toggle-all` offset).
- `css.class` with a value only known at runtime compiles to a class with no rule; use `css.vars()`.
