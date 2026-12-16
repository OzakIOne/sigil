import {
  type Binding,
  type Child,
  type ClassList,
  component,
  type ServiceFreeChild,
} from "sigil/render"
import { element, type Props } from "sigil/host"
import type { EventProp, Handler } from "sigil/host"

/**
 * The optional JSX adapter: `jsxImportSource: "@sigil/jsx"`. It produces the
 * same Views as `h`, so JSX and builder code mix freely. JSX cannot type
 * children (every expression is `JSX.Element`), so use `h` where the content
 * model matters. Compound components are checked: a member (a component
 * declared `inside` a parent) is not a `JSX.Element`, so it is passed as an
 * expression, `<AvatarGroup>{Avatar({ name })}</AvatarGroup>`, and fits
 * nowhere else; the parent refuses JSX elements and text.
 *
 * For the same reason a tag cannot carry the services its component needs:
 * TypeScript types every tag expression as `JSX.Element`, whatever the
 * component returns (`JSX.ElementType` and `LibraryManagedAttributes` check
 * the tag and its props, never the result; microsoft/TypeScript#14729 and
 * #21699 are open). So a tag must need no service (Effect bodies are fine)
 * and cannot fail with a typed error: tsc says "its return type
 * 'View<…, never, Notes | Scope>' is not a valid JSX element". A `{expression}`
 * child keeps its type up to the component's `children` prop, so members that
 * read their parent's service are passed that way, and the parent provides
 * it (`members(parent, children, services)`). Read other services in the page
 * body and pass values down, or build with `h`; wrap a typed failure in
 * `recover` with `h`.
 */

/** What JSX accepts: views that need no services and cannot fail with a typed error. */
export type JsxChild = ServiceFreeChild

type Accessible<A> = A | (() => A)

/**
 * A plain function that sends events; an Effect, or a function returning one,
 * is a type error. `undefined` (a wrapper's optional prop) attaches nothing.
 */
type EventHandlers = {
  readonly [K in keyof GlobalEventHandlersEventMap as EventProp<K>]?:
    Handler<GlobalEventHandlersEventMap[K]> | undefined
}

/**
 * Attributes accept a value or an accessor; an accessor binds the attribute
 * fine-grained. Each also takes `undefined`, so a wrapper forwards its optional
 * props under `exactOptionalPropertyTypes`: the attribute is then absent.
 */
export interface HTMLAttributes extends EventHandlers {
  readonly children?: JsxChild | undefined
  /** A class, an accessor of one, or a list of them (falsy entries dropped). */
  readonly class?: Accessible<string | undefined> | ClassList | undefined
  readonly id?: Accessible<string | undefined> | undefined
  readonly style?:
    Accessible<Record<string, string | number | undefined>> | undefined
  /** A part's reactive binding from `connect`; the host normalizes it to props. */
  readonly bind?: (() => Binding) | undefined
  readonly ref?: ((element: HTMLElement) => void) | undefined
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
