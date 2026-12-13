import { Effect, type Scope } from "effect"
import { SigilError, SIGIL_NO_RUNTIME } from "../diagnostics/codes.ts"
import { type HandlerRuntime, mount } from "../render/scoped.ts"
import { HostEffects } from "../render/platform.ts"
import { getOwner } from "../signal/core.ts"
import { domEffects } from "./effects.ts"
import { normalize } from "./normalize.ts"
import {
  type Child,
  type Host,
  type HostNode,
  mountUnsafe,
  type ServicesOf,
} from "../render/view.ts"

const n = (node: Node): HostNode => node as unknown as HostNode
const d = (node: HostNode): Node => node as unknown as Node

const html = "http://www.w3.org/1999/xhtml"
const namespaces: Record<string, string> = {
  svg: "http://www.w3.org/2000/svg",
  math: "http://www.w3.org/1998/Math/MathML",
}

/**
 * An element in its parent's namespace: inside an `<svg>` every tag (`defs`,
 * `use`, `clipPath`, …) is SVG, and a `foreignObject`'s children are HTML
 * again. `svg` and `math` start their own.
 */
const createElement = (tag: string, parent: HostNode | null): HostNode => {
  let namespace = namespaces[tag]
  if (namespace === undefined && parent !== null) {
    const el = d(parent) as Element
    if (
      el.nodeType === 1 &&
      el.namespaceURI !== html &&
      el.namespaceURI !== null &&
      el.localName !== "foreignObject"
    )
      namespace = el.namespaceURI
  }
  return n(
    namespace === undefined
      ? document.createElement(tag)
      : document.createElementNS(namespace, tag),
  )
}

const booleanAttributes = new Set([
  "disabled",
  "hidden",
  "checked",
  "readonly",
  "required",
  "open",
  "selected",
  "multiple",
  "autofocus",
  "inert",
])
const propertyKeys = new Set(["value", "checked", "selected", "indeterminate"])

type Handler = (event: Event) => void

/**
 * One listener function shared by every element: it reads the handler from a
 * property on the element, so swapping a handler (a machine part changing)
 * never re-adds a listener, and an element costs no Map and no closure.
 *
 * An element built under a runtime (`render`, `mount`) gives its events to
 * it, which also runs handlers that are Effects (`HandlerRuntime.handle`).
 * Without one (`renderUnsafe`) only functions are handlers, and one that
 * returns an Effect throws `SIGIL_NO_RUNTIME` instead of dropping it.
 */
function dispatch(this: Element, event: Event): void {
  const slot = this as unknown as Record<string, unknown>
  const runtime = slot["$$runtime"] as HandlerRuntime | undefined
  if (runtime !== undefined) return runtime.handle(slot, event.type, event)
  const result: unknown = (slot[`$$${event.type}`] as Handler | undefined)?.(
    event,
  )
  // Recognised by its shape (pipeable, yieldable), so this bundle carries no Effect code.
  if (
    typeof result === "object" &&
    result !== null &&
    typeof (result as { pipe?: unknown }).pipe === "function" &&
    Symbol.iterator in result
  )
    throw new SigilError(
      SIGIL_NO_RUNTIME,
      `an "${event.type}" handler returned an Effect under renderUnsafe`,
    )
}

const setEvent = (el: Element, type: string, value: unknown): void => {
  const slot = el as unknown as Record<string, unknown>
  const key = `$$${type}`
  if (!(key in slot)) el.addEventListener(type, dispatch)
  slot["$$runtime"] ??= getOwner()?.runtime
  if (
    typeof value === "object" &&
    value !== null &&
    slot["$$runtime"] === undefined
  )
    throw new SigilError(SIGIL_NO_RUNTIME, `an Effect "${type}" handler`)
  slot[key] = value ?? undefined
}

const setProp = (node: HostNode, key: string, value: unknown): void => {
  const el = node as unknown as HTMLElement
  if (key.startsWith("on") && key.length > 2) {
    setEvent(el, key.slice(2).toLowerCase(), value)
    return
  }
  if (key === "class" || key === "className") {
    el.setAttribute(
      "class",
      value === undefined || value === null ? "" : String(value),
    )
    return
  }
  if (key === "style" && typeof value === "object" && value !== null) {
    for (const [name, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || v === null) el.style.removeProperty(name)
      else el.style.setProperty(name, String(v))
    }
    return
  }
  const name = key === "htmlFor" ? "for" : key
  if (propertyKeys.has(name)) {
    ;(el as unknown as Record<string, unknown>)[name] = value
    return
  }
  if (value === undefined || value === null || value === false) {
    el.removeAttribute(name)
  } else if (value === true || booleanAttributes.has(name)) {
    el.setAttribute(name, "")
  } else {
    el.setAttribute(name, String(value))
  }
}

/** The browser host: real DOM nodes, comment markers, delegated per element. */
export const domHost: Host = {
  createElement,
  createText: (text) => n(document.createTextNode(text)),
  isText: (node) => d(node).nodeType === 3,
  setText: (node, text) => {
    d(node).textContent = text
  },
  createMarker: (label) => n(document.createComment(label)),
  createFragment: () => n(document.createDocumentFragment()),
  parent: (node) => {
    const parent = d(node).parentNode
    return parent === null ? null : n(parent)
  },
  next: (node) => {
    const next = d(node).nextSibling
    return next === null ? null : n(next)
  },
  insert: (parent, node, before) => {
    d(parent).insertBefore(d(node), before === null ? null : d(before))
  },
  remove: (node) => {
    d(node).parentNode?.removeChild(d(node))
  },
  clearBetween: (start, end) => {
    if (d(start).nextSibling === d(end)) return
    const range = document.createRange()
    range.setStartAfter(d(start))
    range.setEndBefore(d(end))
    range.deleteContents()
  },
  setProp,
  normalize,
}

/**
 * Renders into a DOM container under a fresh owner, outside Effect; returns
 * its dispose. Only for views that need nothing, not even a Scope: a view with
 * Effect component bodies, or JSX (whose type cannot say), needs `render`. In
 * exchange an app rendered only with it does not bundle Effect.
 */
export const renderUnsafe = <C extends Child>(
  child: C &
    ([ServicesOf<C>] extends [never]
      ? unknown
      : {
          readonly "needs `render` (a scoped Effect) to provide": ServicesOf<C>
        }),
  container: Node,
): (() => void) => mountUnsafe(domHost, child, n(container))

/**
 * Renders into a DOM container for the lifetime of the Scope; requires the
 * view's services. Its machines run with the browser's `HostEffects`.
 */
export const render = <C extends Child>(
  child: C,
  container: Node,
): Effect.Effect<void, never, Scope.Scope | ServicesOf<C>> =>
  mount(domHost, child, n(container)).pipe(
    Effect.provideService(HostEffects, domEffects),
  )
