import { Effect, type Scope } from "effect"
import { makeRuntime } from "../render/scoped.ts"
import {
  type Child,
  type Host,
  type HostNode,
  mountUnsafe,
  type ServicesOf,
} from "../render/view.ts"
import { domHost } from "./host.ts"

const n = (node: Node): HostNode => node as unknown as HostNode
const d = (node: HostNode): Node => node as unknown as Node

const isMarker = (node: Node | null, label: string): node is Comment =>
  node !== null && node.nodeType === 8 && (node as Comment).data === label

const describe = (node: Node | null): string =>
  node === null
    ? "nothing"
    : node.nodeType === 1
      ? `<${(node as Element).localName}>`
      : node.nodeType === 3
        ? `text "${node.textContent}"`
        : `<!--${node.textContent}-->`

const attributeName = (key: string) =>
  key === "className" ? "class" : key === "htmlFor" ? "for" : key

/**
 * A DOM host that, while `claiming`, returns the nodes already in
 * `container` in document order instead of creating them, and leaves them
 * where they are. Afterwards it is `domHost`.
 */
const claimingHost = (container: Node) => {
  let claiming = true
  let next: Node | null = container.firstChild
  let mismatch: string | undefined
  const rowStarts: Array<Node> = []

  const claim = (node: Node): HostNode => {
    next = node.firstChild
    for (
      let x: Node | null = node;
      next === null && x !== null && x !== container;
      x = x.parentNode
    )
      next = x.nextSibling
    return n(node)
  }
  const fail = (expected: string): void => {
    mismatch = `expected ${expected}, found ${describe(next)}`
  }
  const skipRowStarts = () => {
    while (isMarker(next, "(")) {
      rowStarts.push(next)
      claim(next)
    }
  }

  const element = (tag: string): HostNode => {
    skipRowStarts()
    if (next?.nodeType === 1 && (next as Element).localName === tag)
      return claim(next)
    fail(`<${tag}>`)
    return domHost.createElement(tag)
  }
  const text = (value: string): HostNode => {
    skipRowStarts()
    if (value === "" && next !== null) {
      const empty = document.createTextNode("")
      next.parentNode!.insertBefore(empty, next)
      return n(empty)
    }
    if (next?.nodeType === 3 && (next as Text).data.startsWith(value)) {
      if ((next as Text).data.length > value.length)
        (next as Text).splitText(value.length)
      return claim(next)
    }
    fail(`text "${value}"`)
    return domHost.createText(value)
  }
  const marker = (label: string): HostNode => {
    if (label === "(" && !isMarker(next, "(")) {
      const start = rowStarts.pop()
      if (start !== undefined) return n(start)
    } else {
      if (label !== "(") skipRowStarts()
      if (isMarker(next, label)) return claim(next)
    }
    fail(`<!--${label}-->`)
    return domHost.createMarker(label)
  }

  const live = () => claiming && mismatch === undefined
  const host: Host = {
    ...domHost,
    createElement: (tag) =>
      live() ? element(tag) : domHost.createElement(tag),
    createText: (value) => (live() ? text(value) : domHost.createText(value)),
    createMarker: (label) =>
      live() ? marker(label) : domHost.createMarker(label),
    insert: (parent, node, before) => {
      if (
        claiming &&
        (d(parent).nodeType === 11 || d(node).parentNode === d(parent))
      )
        return
      domHost.insert(parent, node, before)
    },
    remove: (node) => {
      if (!claiming) domHost.remove(node)
    },
    clearBetween: (start, end) => {
      if (!claiming) domHost.clearBetween!(start, end)
    },
    setProp: (el, key, value) => {
      if (
        claiming &&
        (typeof value === "string" || typeof value === "number") &&
        (d(el) as Element).getAttribute(attributeName(key)) === String(value)
      )
        return
      domHost.setProp(el, key, value)
    },
  }
  /** Ends claiming; returns the mismatch, if a node was not where expected. */
  const finish = (): string | undefined => {
    claiming = false
    return mismatch
  }
  return { host, finish }
}

/**
 * Like `render`, but adopts the HTML `renderToString` put in `container`:
 * its elements, text and markers become the view's nodes, props are applied
 * and handlers attached. Nothing moves; only empty text nodes, which HTML
 * cannot carry, are created, and text the parser merged is split. When the HTML does
 * not match the view, it logs a `sigil: hydration mismatch` warning, clears
 * the container and renders normally.
 */
export const hydrate = Effect.fnUntraced(function* <C extends Child>(
  child: C,
  container: Node,
): Effect.fn.Return<void, never, Scope.Scope | ServicesOf<C>> {
  const runtime = yield* makeRuntime
  container.insertBefore(document.createComment("sigil"), container.firstChild)
  container.appendChild(document.createComment("/sigil"))
  const claiming = claimingHost(container)
  const adopted = mountUnsafe(claiming.host, child, n(container), runtime)
  const mismatch = claiming.finish()
  let dispose = adopted
  if (mismatch !== undefined) {
    yield* Effect.logWarning(
      `sigil: hydration mismatch, ${mismatch}; rendering again`,
    )
    adopted()
    ;(container as ParentNode).replaceChildren()
    dispose = mountUnsafe(domHost, child, n(container), runtime)
  }
  yield* Effect.addFinalizer(() => Effect.sync(dispose))
})
