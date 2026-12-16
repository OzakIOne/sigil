import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { renderToString } from "sigil/tree"

/**
 * A wrapper's optional props forwarded to an element compile under
 * `exactOptionalPropertyTypes` (the repo's tsconfig has it): an absent prop is
 * `undefined`, which an element's attributes and handlers accept. Left
 * `undefined`, a handler is no listener and an attribute is absent.
 */

type ButtonProps = {
  readonly id?: string
  readonly class?: string
  readonly style?: Record<string, string>
  readonly disabled?: boolean | (() => boolean)
  readonly onClick?: (event: MouseEvent) => void
  readonly onKeyDown?: (event: KeyboardEvent) => void
  readonly ref?: (element: HTMLElement) => void
}

const Button = (props: ButtonProps) => (
  <button
    id={props.id}
    class={props.class}
    style={props.style}
    disabled={props.disabled}
    onClick={props.onClick}
    onKeyDown={props.onKeyDown}
    ref={props.ref}
  >
    Save
  </button>
)

it.effect("optional props left undefined: no attribute, no listener", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const added: Array<string> = []
    const addEventListener = HTMLElement.prototype.addEventListener
    HTMLElement.prototype.addEventListener = function (
      this: HTMLElement,
      ...args: Parameters<typeof addEventListener>
    ) {
      added.push(args[0])
      return addEventListener.apply(this, args)
    }
    try {
      yield* render(<Button />, container)
    } finally {
      HTMLElement.prototype.addEventListener = addEventListener
    }
    const button = container.querySelector("button")!
    expect(button.getAttributeNames()).toEqual([])
    expect(added).toEqual([])
    expect(yield* renderToString(<Button />)).toContain("<button>Save</button>")
  }).pipe(Effect.scoped),
)

it.effect("optional props given: attributes set, handler called", () =>
  Effect.gen(function* () {
    const container = document.createElement("div")
    const clicks: Array<string> = []
    yield* render(
      <Button
        id="save"
        class="primary"
        disabled={() => false}
        onClick={(event) => clicks.push(event.type)}
      />,
      container,
    )
    const button = container.querySelector("button")!
    expect(button.id).toBe("save")
    expect(button.className).toBe("primary")
    expect(button.hasAttribute("disabled")).toBe(false)
    button.click()
    expect(clicks).toEqual(["click"])
  }).pipe(Effect.scoped),
)
