import { batch, type Signal, signal } from "../signal/core.ts"

/**
 * A projection: a read-only reactive view of a value that only `reconcile`
 * changes. Reading a property inside a computed, a watcher or a view binding
 * subscribes to that property alone, so a new value notifies only the paths
 * that differ: changing the title of row 500 of 10,000 reruns the bindings
 * that read row 500's title. Arrays are matched by key (`key`, by default an
 * item's `id`, else its index), so a row keeps its projection, and `For`
 * keeps its nodes, while it stays in the list. Writing to a projection
 * throws: machines are the only writers.
 */

export type Projected<A> = A extends (...args: never) => unknown
  ? A
  : A extends ReadonlyArray<infer X>
    ? ReadonlyArray<Projected<X>>
    : A extends object
      ? { readonly [K in keyof A]: Projected<A[K]> }
      : A

export type KeyOf = (item: unknown, index: number) => unknown

export const defaultKey: KeyOf = (item, index) =>
  typeof item === "object" &&
  item !== null &&
  "id" in item &&
  (item as { id: unknown }).id !== undefined
    ? (item as { id: unknown }).id
    : index

const isTree = (value: unknown): value is object => {
  if (typeof value !== "object" || value === null) return false
  if (Array.isArray(value)) return true
  const proto = Object.getPrototypeOf(value)
  return (
    proto === Object.prototype ||
    proto === null ||
    // Schema classes and effect-machine states: data objects with own fields.
    !(
      value instanceof Date ||
      value instanceof Map ||
      value instanceof Set ||
      value instanceof RegExp ||
      ArrayBuffer.isView(value)
    )
  )
}

interface Node {
  raw: object
  readonly array: boolean
  /** Keys, length and order: what iteration, `length` and `in` read. */
  readonly shape: Signal<number>
  /** One signal per property read so far: a leaf's value, or a child's projection. */
  readonly props: Map<PropertyKey, Signal<unknown>>
  /** Children by property (objects) or by key (arrays). */
  children: Map<unknown, Node>
  /** For arrays: the key of each index. */
  keys: Array<unknown>
  readonly proxy: object
}

const refuse = () => {
  throw new TypeError(
    "sigil: a projection is read-only; send an event to the machine that owns it",
  )
}

const makeNode = (raw: object, key: KeyOf): Node => {
  const node: Node = {
    raw,
    array: Array.isArray(raw),
    shape: signal(0),
    props: new Map(),
    children: new Map(),
    keys: [],
    proxy: undefined as never,
  }
  const childAt = (prop: PropertyKey): Node | undefined =>
    node.array
      ? typeof prop === "string" && /^\d+$/.test(prop)
        ? node.children.get(node.keys[Number(prop)])
        : undefined
      : node.children.get(prop)
  const valueAt = (prop: PropertyKey): unknown => {
    const child = childAt(prop)
    return child === undefined
      ? (node.raw as Record<PropertyKey, unknown>)[prop]
      : child.proxy
  }
  ;(node as { proxy: object }).proxy = new Proxy(raw, {
    get: (_, prop) => {
      if (prop === "length" || typeof prop === "symbol") {
        node.shape()
        const value = Reflect.get(node.raw, prop)
        // Iteration goes through the proxy, so each item is a projection.
        return prop === Symbol.iterator && node.array
          ? function* () {
              for (let i = 0; i < node.keys.length; i++)
                yield valueAt(String(i))
            }
          : value
      }
      if (!Object.prototype.hasOwnProperty.call(node.raw, prop)) {
        const value = Reflect.get(node.raw, prop)
        // Array methods read through the proxy, so they track what they read.
        if (node.array && typeof value === "function") {
          node.shape()
          return (...args: Array<unknown>) =>
            (value as (...a: Array<unknown>) => unknown).apply(
              Array.from({ length: node.keys.length }, (_, i) =>
                valueAt(String(i)),
              ),
              args,
            )
        }
        return value
      }
      if (node.array) {
        node.shape()
        return valueAt(prop)
      }
      let cell = node.props.get(prop)
      if (cell === undefined) {
        cell = signal<unknown>(valueAt(prop))
        node.props.set(prop, cell)
      }
      return cell()
    },
    has: (_, prop) => {
      node.shape()
      return Reflect.has(node.raw, prop)
    },
    ownKeys: () => {
      node.shape()
      return Reflect.ownKeys(node.raw)
    },
    getOwnPropertyDescriptor: (_, prop) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(node.raw, prop)
      return descriptor === undefined
        ? undefined
        : { ...descriptor, configurable: true, value: valueAt(prop) }
    },
    set: refuse,
    deleteProperty: refuse,
    defineProperty: refuse,
  })
  reconcileNode(node, raw, key, true)
  return node
}

/** Makes `node` show `next`, writing only the signals of what changed. */
const reconcileNode = (
  node: Node,
  next: object,
  key: KeyOf,
  first = false,
): void => {
  const previous = node.raw
  node.raw = next
  let reshaped = false
  if (node.array) {
    const items = next as ReadonlyArray<unknown>
    const keys = items.map((item, i) => key(item, i))
    const children = new Map<unknown, Node>()
    items.forEach((item, i) => {
      if (!isTree(item)) return
      const old = node.children.get(keys[i])
      if (old !== undefined && old.array === Array.isArray(item)) {
        reconcileNode(old, item, key)
        children.set(keys[i], old)
      } else children.set(keys[i], makeNode(item, key))
    })
    // Primitive items have no node of their own: a changed one reshapes the array.
    const previousItems = previous as ReadonlyArray<unknown>
    reshaped =
      keys.length !== node.keys.length ||
      keys.some((k, i) => !Object.is(k, node.keys[i])) ||
      items.some(
        (item, i) => !isTree(item) && !Object.is(item, previousItems[i]),
      ) ||
      [...children].some(([k, child]) => node.children.get(k) !== child)
    node.keys = keys
    node.children = children
  } else {
    const record = next as Record<PropertyKey, unknown>
    const before = previous as Record<PropertyKey, unknown>
    const props = Reflect.ownKeys(record)
    reshaped =
      !first &&
      (props.length !== Reflect.ownKeys(before).length ||
        props.some((p) => !Object.prototype.hasOwnProperty.call(before, p)))
    const children = new Map<unknown, Node>()
    for (const prop of props) {
      const value = record[prop]
      const old = node.children.get(prop)
      let shown: unknown = value
      if (isTree(value)) {
        if (old !== undefined && old.array === Array.isArray(value)) {
          reconcileNode(old, value, key)
          children.set(prop, old)
        } else children.set(prop, makeNode(value, key))
        shown = children.get(prop)!.proxy
      }
      node.props.get(prop)?.set(shown)
    }
    for (const [prop, cell] of node.props)
      if (!Object.prototype.hasOwnProperty.call(record, prop))
        cell.set(undefined)
    node.children = children
  }
  if (reshaped && !first) node.shape.update((n) => n + 1)
}

export interface Projection<A> {
  readonly value: () => Projected<A>
  readonly reconcile: (next: A) => void
}

/**
 * A projection of `initial`; `reconcile` makes it show a new value. A root
 * that is not an object (a number, a string) is held in one signal.
 */
export const project = <A>(
  initial: A,
  key: KeyOf = defaultKey,
): Projection<A> => {
  if (!isTree(initial)) {
    const cell = signal<unknown>(initial)
    let root: Node | undefined
    return {
      value: () => (root === undefined ? cell() : root.proxy) as Projected<A>,
      reconcile: (next) => {
        if (isTree(next)) {
          root = makeNode(next, key)
          cell.set(root.proxy)
        } else cell.set(next)
      },
    }
  }
  let root = makeNode(initial, key)
  const cell = signal<object>(root.proxy)
  return {
    value: () => cell() as Projected<A>,
    reconcile: (next) =>
      batch(() => {
        if (isTree(next) && Array.isArray(next) === root.array)
          reconcileNode(root, next, key)
        else if (isTree(next)) {
          root = makeNode(next, key)
          cell.set(root.proxy)
        } else cell.set(next as object)
      }),
  }
}
