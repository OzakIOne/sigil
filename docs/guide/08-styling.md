# Styling

Examples style with [yumcss](https://github.com/astahmer/yumcss) through `@sigil/design`: typed style objects
checked against sigil's **preset**, compiled to atomic CSS at build time. The details, sizes and limits are in
[styling.md](../styling.md).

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

Arguments merge left to right, so shared declarations live in a plain object. At build time each call becomes a
string literal and its rules go to one stylesheet; nothing of yumcss is left in the bundle.

## Reactive classes

A reactive `class` picks between classes that were compiled ahead of time. The binding updates one attribute.

```ts snippets/styling.test.ts
    return h.button(
      {
        class: () => (toggle.matches("Live") ? styles.live : styles.paused),
        onClick: () => toggle.send(FeedEvent.Toggle),
      },
      "toggle",
    )
```

Build the class names once, outside the accessor, and choose in the accessor: a value computed at runtime
(`css.class({ color: userInput })`) has no rule in the stylesheet.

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

## The same tokens in a terminal

`@sigil/design/terminal` lowers yumcss's design vocabulary (`$frame`, `$layout`, `$text`) to `@sigil/terminal`
props: lengths become cells, palette colors become ANSI colors.

```ts snippets/styling.test.ts
const frame = box({
  $frame: { border: "$cyan-400", corners: "md", padX: "sm" },
  $layout: { flow: "stackX", gap: "sm" },
})
const ok = text({ $text: { color: "$green-400", weight: "strong" } })

expect(frame).toEqual({
  border: "round",
  borderColor: "cyan",
  paddingX: 1,
  direction: "row",
  gap: 1,
})
expect(ok).toEqual({ color: "green", bold: true })
```

Spread the result into `t.box` / `t.text` props: `t.box({ ...frame, title: "CPU" }, …)`.
