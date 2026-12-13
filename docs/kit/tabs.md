# Tabs

`Tabs` from `@sigil/kit` follows the WAI-ARIA Authoring Practices
[tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/), with automatic activation: a tab is selected when it
receives focus. The selected value is the machine's state; moving focus with the selection is its work, through the
host's **host effects** (`focused`, `focus`), so the rows below hold on every host.

```ts
const setup = Tabs.setup({ values: ["profile", "danger"], label: "Settings" })
const tabs = Tabs.connect(yield* useMachine(Tabs.machine, setup), setup)
// parts: root, list, trigger(value), content(value)
```

Options: `defaultValue`, `loop` (arrow keys wrap, the default), `orientation` (`"horizontal"`, the default, or
`"vertical"`), and `label` (the tab list's name). To hear a new selection, watch `api.value()`.

Each row has a test in [`packages/kit/test/apg.test.tsx`](../../packages/kit/test/apg.test.tsx) (happy-dom, named by
the row id) and a check of the same id in `pnpm browser:kit` (headless Chrome, with axe-core on every state). T-K1 to
T-K4 and T-K6 also run on the terminal host in [`packages/kit/test/hosts.test.tsx`](../../packages/kit/test/hosts.test.tsx).

## Keyboard

| Row  | APG requirement                                                            | How the kit does it                                                                                  |
| ---- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| T-K1 | Tab into the tab list focuses the selected tab.                            | Only the selected tab is a tab stop: `tabStop: value() === item` (roving `tabindex`).                |
| T-K2 | Tab from the tab list moves to the selected panel.                         | Panels are tab stops (`tabStop: true`), and the hidden ones are out of the sequence.                 |
| T-K3 | Left Arrow focuses the previous tab, wrapping to the last; it is selected. | `list`'s `onKey` sends `Move({ by: "previous" })`; focus follows the selection while it is on a tab. |
| T-K4 | Right Arrow focuses the next tab, wrapping to the first; it is selected.   | `Move({ by: "next" })`, the same way.                                                                |
| T-K5 | Enter or Space activates the focused tab.                                  | `trigger`'s `onPress` sends `Select`.                                                                |
| T-K6 | Home and End focus and select the first and the last tab.                  | `Move({ by: "first" })`, `Move({ by: "last" })`.                                                     |
| T-K7 | A vertical tab list uses Down and Up instead of Right and Left.            | `orientation: "vertical"`: `onKey` maps ArrowDown / ArrowUp, and ignores Left and Right.             |

## ARIA

| Row  | APG requirement                                                    | Binding (`connect`) → the web's attribute                                                   |
| ---- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| T-A1 | The tab container has role `tablist` and a name.                   | `list`: `role: "tablist"`, `label` → `role="tablist"`, `aria-label`                         |
| T-A2 | Each tab has role `tab` and is inside the tab list.                | `trigger`: `role: "tab"`, `tabStop` → `role="tab"`, `tabindex="0"` / `"-1"`                 |
| T-A3 | Each panel has role `tabpanel`.                                    | `content`: `role: "tabpanel"`, `tabStop: true`, `hidden` → `role`, `tabindex="0"`, `hidden` |
| T-A4 | Each tab has `aria-controls` pointing at its panel.                | `trigger`: `controls: panel's id` → `aria-controls`                                         |
| T-A5 | The selected tab has `aria-selected="true"`, the others `"false"`. | `trigger`: `selected` → `aria-selected`                                                     |
| T-A6 | Each panel has `aria-labelledby` pointing at its tab.              | `content`: `labelledBy: tab's id` → `aria-labelledby`                                       |
| T-A7 | A tab list says its orientation.                                   | `list`: `orientation` → `aria-orientation`                                                  |

The pattern's optional keys (Delete to close a tab, Shift+F10 for a menu) and manual activation are not part of the
kit.
