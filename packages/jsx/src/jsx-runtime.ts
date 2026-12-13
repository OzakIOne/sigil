import type { Effect } from "effect"
import {
  type Child,
  component,
  element,
  type Props,
  type ServiceFreeChild,
} from "sigil/render"

/**
 * The optional JSX adapter: `jsxImportSource: "@sigil/jsx"`. It produces the
 * same Views as `h`, so JSX and builder code mix freely. JSX cannot type
 * children (every expression is `JSX.Element`), so use `h` where the content
 * model matters. Compound components are checked: a member (a component
 * declared `inside` a parent) is not a `JSX.Element`, so it is passed as an
 * expression, `<AvatarGroup>{Avatar({ name })}</AvatarGroup>`, and fits
 * nowhere else; the parent refuses JSX elements and text.
 *
 * For the same reason a JSX expression cannot carry the services its
 * components need. So JSX only accepts components that need none (Effect
 * bodies are fine): a component that reads a service is a type error in JSX.
 * Read services in the page body, which is typed, and pass values down. A
 * component whose body can fail with a typed error is refused too: wrap it in
 * `recover` with `h`.
 */

/** What JSX accepts: views that need no services and cannot fail with a typed error. */
export type JsxChild = ServiceFreeChild

type Accessible<A> = A | (() => A)

/**
 * A function, an Effect, or a function returning an Effect that can neither
 * fail nor need a service; it runs in the component's Scope.
 */
type EventHandler<Ev> =
  | ((event: Ev) => void | Effect.Effect<void, never, never>)
  | Effect.Effect<void, never, never>

type EventHandlers = {
  readonly [
    K in keyof GlobalEventHandlersEventMap as `on${Capitalize<K>}`
  ]?: EventHandler<GlobalEventHandlersEventMap[K]>
}

/** Attributes accept a value or an accessor; an accessor binds the attribute fine-grained. */
export interface HTMLAttributes extends EventHandlers {
  readonly children?: JsxChild
  readonly class?: Accessible<string | undefined>
  readonly id?: Accessible<string | undefined>
  readonly style?: Accessible<Record<string, string | number | undefined>>
  /** A reactive prop bag, such as a machine part from `connect`. */
  readonly bind?: () => Props
  readonly ref?: (element: HTMLElement) => void
  readonly [attribute: string]: unknown
}

export const Fragment = (props: { readonly children?: JsxChild }): JsxChild =>
  props.children

export const jsx = (
  type: string | ((props: never) => Child),
  props: Props,
): Child =>
  typeof type === "string"
    ? element(type, props)
    : type === Fragment
      ? (props["children"] as Child)
      : component(type as (props: Props) => Child)(props)

export const jsxs = jsx
export const jsxDEV = jsx

export declare namespace JSX {
  /**
   * Service-free, so a component that needs a service is a type error in JSX.
   * It may still need `Scope` (Effect bodies), so JSX is rendered with `render`.
   */
  type Element = ServiceFreeChild
  interface ElementChildrenAttribute {
    children: {}
  }
  type IntrinsicElements = {
    readonly [K in keyof HTMLElementTagNameMap]: HTMLAttributes
  } & {
    readonly [K in keyof SVGElementTagNameMap]: HTMLAttributes
  }
}
