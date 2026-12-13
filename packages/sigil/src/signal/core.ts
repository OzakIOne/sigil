/**
 * Push-pull signal graph with ownership, in the Reactively/alien-signals
 * family: writes push CHECK/DIRTY marks down, reads pull and recompute only
 * what is stale. Watchers flush synchronously once the outermost batch ends.
 */

import type { Runtime } from "./services.ts"

const CLEAN = 0
const CHECK = 1
const DIRTY = 2
type NodeState = typeof CLEAN | typeof CHECK | typeof DIRTY

export interface Accessor<A> {
  (): A
}

export interface Signal<A> extends Accessor<A> {
  readonly set: (value: A) => void
  readonly update: (f: (value: A) => A) => void
  readonly peek: () => A
}

export interface Owner {
  readonly parent: Owner | undefined
  children: Array<Owner> | undefined
  cleanups: Array<() => void> | undefined
  /** What runs Effects here: the services and Scope of the nearest component, inherited from the parent. */
  runtime: Runtime | undefined
  disposed: boolean
}

let currentOwner: Owner | undefined
let currentObserver: AnyComputation | undefined
let trackedSources: Array<Source> | undefined
let batchDepth = 0
const pendingWatchers: Array<AnyComputation> = []

// eslint-disable-next-line typescript/no-explicit-any -- variance: a graph holds computations of every type
type AnyComputation = Computation<any>

interface Source {
  observers: Array<AnyComputation> | undefined
  readonly refresh: () => void
}

const disposeOwner = (owner: Owner): void => {
  if (owner.children !== undefined) {
    const children = owner.children
    owner.children = undefined
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]!
      child.disposed = true
      if (child instanceof Computation) child.detach()
      disposeOwner(child)
    }
  }
  if (owner.cleanups !== undefined) {
    const cleanups = owner.cleanups
    owner.cleanups = undefined
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!()
  }
}

/**
 * The owner of code that runs in a fiber started by a component (set by the
 * Effect runtime), so a computation created there is disposed with it.
 */
let fiberOwner: () => Owner | undefined = () => undefined

export const setFiberOwner = (lookup: () => Owner | undefined): void => {
  fiberOwner = lookup
}

/** The owner a computation created now belongs to (internal: lazily made handle accessors keep their handle's). */
export const ownerNow = (): Owner | undefined => currentOwner ?? fiberOwner()

const adopt = (node: AnyComputation, parent: Owner | undefined): void => {
  if (parent === undefined) return
  if (parent.disposed) {
    node.disposed = true
    return
  }
  ;(parent.children ??= []).push(node)
}

class SignalNode<A> implements Source {
  observers: Array<AnyComputation> | undefined = undefined
  value: A
  readonly equals: (a: A, b: A) => boolean
  constructor(value: A, equals: (a: A, b: A) => boolean) {
    this.value = value
    this.equals = equals
  }
  refresh(): void {}
  read(): A {
    if (currentObserver !== undefined) trackedSources!.push(this)
    return this.value
  }
  write(value: A): void {
    if (this.equals(this.value, value)) return
    this.value = value
    if (this.observers === undefined) return
    batchDepth++
    for (const observer of this.observers) observer.mark(DIRTY)
    batchDepth--
    if (batchDepth === 0) flush()
  }
}

class Computation<A> implements Source, Owner {
  observers: Array<AnyComputation> | undefined = undefined
  sources: Array<Source> | undefined = undefined
  children: Array<Owner> | undefined = undefined
  cleanups: Array<() => void> | undefined = undefined
  runtime: Runtime | undefined
  disposed = false
  state: NodeState = DIRTY
  value: A | undefined = undefined
  readonly fn: (previous: A | undefined) => A
  readonly parent: Owner | undefined
  readonly isWatcher: boolean
  readonly equals: (a: A, b: A) => boolean
  constructor(
    fn: (previous: A | undefined) => A,
    parent: Owner | undefined,
    isWatcher: boolean,
    equals: (a: A, b: A) => boolean,
  ) {
    this.fn = fn
    this.parent = parent
    this.runtime = parent?.runtime
    this.isWatcher = isWatcher
    this.equals = equals
  }

  mark(state: NodeState): void {
    if (this.state >= state || this.disposed) return
    if (this.state === CLEAN && this.isWatcher) pendingWatchers.push(this)
    this.state = state
    if (this.observers !== undefined) {
      for (const observer of this.observers) observer.mark(CHECK)
    }
  }

  refresh(): void {
    if (this.disposed) return
    if (this.state === CHECK) {
      for (const source of this.sources!) {
        source.refresh()
        if ((this.state as NodeState) === DIRTY) break
      }
    }
    if (this.state === DIRTY) this.run()
    this.state = CLEAN
  }

  read(): A {
    if (currentObserver !== undefined) trackedSources!.push(this)
    this.refresh()
    return this.value as A
  }

  run(): void {
    disposeOwner(this)
    const previousOwner = currentOwner
    const previousObserver = currentObserver
    const previousTracked = trackedSources
    currentOwner = this
    currentObserver = this
    trackedSources = []
    let next: A
    try {
      next = this.fn(this.value)
    } finally {
      const tracked = trackedSources
      currentOwner = previousOwner
      currentObserver = previousObserver
      trackedSources = previousTracked
      this.relink(tracked)
    }
    const changed = this.value === undefined || !this.equals(this.value, next)
    this.value = next
    if (changed && this.observers !== undefined) {
      for (const observer of this.observers) observer.state = DIRTY
    }
  }

  relink(tracked: Array<Source>): void {
    const previous = this.sources
    const unique = tracked.length > 1 ? [...new Set(tracked)] : tracked
    if (previous !== undefined) {
      for (const source of previous) {
        if (!unique.includes(source)) unlink(source, this)
      }
    }
    for (const source of unique) {
      if (previous === undefined || !previous.includes(source)) {
        ;(source.observers ??= []).push(this)
      }
    }
    this.sources = unique
  }

  detach(): void {
    if (this.sources !== undefined) {
      for (const source of this.sources) unlink(source, this)
      this.sources = undefined
    }
  }
}

const unlink = (source: Source, observer: AnyComputation): void => {
  const observers = source.observers
  if (observers === undefined) return
  const index = observers.indexOf(observer)
  if (index >= 0) {
    observers[index] = observers[observers.length - 1]!
    observers.pop()
  }
}

const flush = (): void => {
  while (pendingWatchers.length > 0) {
    const watchers = pendingWatchers.splice(0)
    for (const watcher of watchers) watcher.refresh()
  }
}

/** A writable value. Reading it inside a computed or watcher subscribes. */
export const signal = <A>(
  initial: A,
  options?: { readonly equals?: (a: A, b: A) => boolean },
): Signal<A> => {
  const node = new SignalNode(initial, options?.equals ?? Object.is)
  const read = (() => node.read()) as Signal<A> & {
    set: Signal<A>["set"]
    update: Signal<A>["update"]
    peek: Signal<A>["peek"]
  }
  read.set = (value) => node.write(value)
  read.update = (f) => node.write(f(node.value))
  read.peek = () => node.value
  return read
}

/** A lazy, cached derivation. It recomputes only when read after a source changed. */
export const computed = <A>(
  fn: (previous: A | undefined) => A,
  options?: { readonly equals?: (a: A, b: A) => boolean },
): Accessor<A> => {
  const parent = ownerNow()
  const node = new Computation(fn, parent, false, options?.equals ?? Object.is)
  adopt(node, parent)
  return () => node.read()
}

/**
 * Runs `fn` now and again after any signal it read changes. Children created
 * inside are disposed before each rerun, and `onCleanup` runs then too.
 */
export const watch = (fn: () => void): (() => void) => {
  const parent = ownerNow()
  const node = new Computation<undefined>(
    () => {
      fn()
      return undefined
    },
    parent,
    true,
    () => false,
  )
  adopt(node, parent)
  node.refresh()
  return () => {
    node.disposed = true
    node.detach()
    disposeOwner(node)
  }
}

/**
 * `selector(source)` returns `isSelected(key)`. A computation that asks about
 * one key is notified only when that key starts or stops matching, so moving
 * a selection across a list of n rows reruns two bindings, not n.
 */
export const selector = <K>(source: Accessor<K>): ((key: K) => boolean) => {
  const entries = new Map<
    K,
    { readonly node: SignalNode<boolean>; count: number }
  >()
  let current = untrack(source)
  watch(() => {
    const next = source()
    if (Object.is(next, current)) return
    const previous = current
    current = next
    batch(() => {
      entries.get(previous)?.node.write(false)
      entries.get(next)?.node.write(true)
    })
  })
  return (key) => {
    let entry = entries.get(key)
    if (entry === undefined) {
      entry = {
        node: new SignalNode(Object.is(key, current), Object.is),
        count: 0,
      }
      entries.set(key, entry)
    }
    const held = entry
    held.count++
    onCleanup(() => {
      if (--held.count === 0) entries.delete(key)
    })
    return held.node.read()
  }
}

/** Defers watchers until `fn` returns, so several writes cause one rerun. */
export const batch = <A>(fn: () => A): A => {
  batchDepth++
  try {
    return fn()
  } finally {
    batchDepth--
    if (batchDepth === 0) flush()
  }
}

/** Reads signals inside `fn` without subscribing the current computation. */
export const untrack = <A>(fn: () => A): A => {
  const previous = currentObserver
  const previousTracked = trackedSources
  currentObserver = undefined
  trackedSources = undefined
  try {
    return fn()
  } finally {
    currentObserver = previous
    trackedSources = previousTracked
  }
}

/** Opens a new ownership scope. Nothing created inside outlives `dispose`. */
export const owner = <A>(
  fn: (dispose: () => void) => A,
  parent: Owner | undefined = currentOwner,
): A => {
  const owner: Owner = {
    parent,
    children: undefined,
    cleanups: undefined,
    runtime: parent?.runtime,
    disposed: false,
  }
  const dispose = () => {
    owner.disposed = true
    disposeOwner(owner)
  }
  return runWithOwner(owner, () => untrack(() => fn(dispose)))
}

/** Registers `fn` to run when the current owner reruns or is disposed. */
export const onCleanup = (fn: () => void): void => {
  const owner = ownerNow()
  if (owner === undefined) return
  if (owner.disposed) return fn()
  ;(owner.cleanups ??= []).push(fn)
}

export const getOwner = (): Owner | undefined => currentOwner

/** Whether a read now subscribes a computation (internal: projections skip work when it does not). */
export const isTracking = (): boolean => currentObserver !== undefined

export const runWithOwner = <A>(owner: Owner | undefined, fn: () => A): A => {
  const previous = currentOwner
  currentOwner = owner
  try {
    return fn()
  } finally {
    currentOwner = previous
  }
}
