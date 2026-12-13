# Dialog

`Dialog` from `@sigil/kit` follows the WAI-ARIA Authoring Practices
[modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Its machine owns the behaviour; the
platform work (focus, keys, a press outside, scrolling) is the host's **host effects**, so the rows below hold on the
DOM, in React and React Native, and in the terminal (rows marked _web_ need a pointer or a scrolling page).

```ts
const setup = Dialog.setup({ modal: true }) // modal by default
const dialog = Dialog.connect(yield* useMachine(Dialog.machine, setup), setup)
// parts: trigger, backdrop, content, title, description, closeTrigger
```

Each row has a test in [`packages/kit/test/apg.test.tsx`](../../packages/kit/test/apg.test.tsx) (happy-dom, named by
the row id) and a check of the same id in `pnpm browser:kit` (headless Chrome, with axe-core on every state). The rows
D-K1 to D-K5 also run on the terminal host in [`packages/kit/test/hosts.test.tsx`](../../packages/kit/test/hosts.test.tsx).

## Keyboard

| Row  | APG requirement                                                                | How the kit does it                                                                                                          |
| ---- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| D-K1 | When the dialog opens, focus moves to an element inside it.                    | `Open` waits until `content` is shown (`shown`), then `focus(content, { first: true })`: its first tab stop, or itself.      |
| D-K2 | Tab moves to the next tab stop inside; from the last, to the first.            | `trapFocus(content)` while `Open` and modal.                                                                                 |
| D-K3 | Shift+Tab moves to the previous tab stop inside; from the first, to the last.  | The same trap.                                                                                                               |
| D-K4 | Escape closes the dialog.                                                      | `keys` while `Open` sends `Dismiss({ reason: "escape" })` (`closeOnEscape: false` turns it off).                             |
| D-K5 | When it closes, focus returns to the element that opened it.                   | `restoreFocus(trigger)` on entering `Open`: leaving `Open` gives focus back to what had it, or to the trigger.               |
| D-K6 | Content outside a modal dialog is out of reach (_web_: pointer and scrolling). | `lockScroll` while modal; `outsidePress` sends `Dismiss({ reason: "outside" })` (`closeOnOutsideClick: false` turns it off). |
| D-K7 | A non-modal dialog leaves the rest of the page reachable.                      | `modal: false`: no trap, no scroll lock, no `aria-modal`.                                                                    |

## ARIA

| Row  | APG requirement                                        | Binding (`connect`) → the web's attribute                                                                                                        |
| ---- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-A1 | The container has role `dialog`.                       | `content`: `role: "dialog"` → `role="dialog"`                                                                                                    |
| D-A2 | A modal dialog has `aria-modal="true"`.                | `content`: `modal: true` → `aria-modal="true"`                                                                                                   |
| D-A3 | It is named by its visible title (`aria-labelledby`).  | `content`: `labelledBy: title's id` → `aria-labelledby`                                                                                          |
| D-A4 | It may point at a description (`aria-describedby`).    | `content`: `describedBy: description's id` → `aria-describedby`                                                                                  |
| D-A5 | The trigger says what it opens and whether it is open. | `trigger`: `popup: "dialog"`, `expanded`, `controls` → `aria-haspopup`, `aria-expanded`, `aria-controls`; `onPress` → `type="button"`, `onClick` |
| D-A6 | The close button has an accessible name.               | `closeTrigger`: `label: "Close"` → `aria-label="Close"`                                                                                          |

The title and description must be rendered for D-A3 and D-A4 to point at something; axe in `browser:kit` fails on a
reference to a missing id.
