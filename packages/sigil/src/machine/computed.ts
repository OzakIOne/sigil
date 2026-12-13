import type { Accessor } from "../signal/core.ts"

/**
 * Computed values: values derived from a machine's state, declared on the
 * machine (`valueMachine({ computed })`, `withComputed(machine, …)`). Its
 * handle reads each through an accessor (`handle.computed.canSubmit()`),
 * notified only when it changes, and the event log, the replay and the
 * WebMCP `<name>.state` tool see them next to the encoded state. A computed
 * value is a pure function of the state, and JSON data.
 */

export const ComputedTypeId = "~sigil/machine/Computed" as const

const Original = Symbol("sigil/machine/Original")

/** How each computed value is derived from `From` (a state, or a value machine's value). */
export type ComputedDefs<From, C> = {
  readonly [K in keyof C]: (from: From) => C[K]
}

/** What a machine with computed values carries: each one, as a function of the state. */
export interface HasComputed<C> {
  readonly [ComputedTypeId]: {
    readonly [K in keyof C]: (state: never) => C[K]
  }
}

/** The computed values of a machine `M`: `{}` when it declares none. */
export type ComputedOf<M> = M extends HasComputed<infer C> ? C : {}

/** A handle's accessors of computed values `C`. */
export type ComputedAccessors<C> = {
  readonly [K in keyof C]: Accessor<C[K]>
}

/**
 * Declares computed values on a `Machine.make` machine, each a function of
 * its state; `useMachine`'s handle reads them as `handle.computed.<name>()`.
 *
 * ```ts
 * const dialog = withComputed(Dialog.machine, {
 *   open: (state) => state._tag === "Open",
 * })
 * const handle = yield* useMachine(dialog, Dialog.setup({}))
 * handle.computed.open()
 * ```
 */
export const withComputed = <
  M extends { readonly stateSchema: { readonly Type: unknown } },
  C,
>(
  machine: M,
  computed: ComputedDefs<M["stateSchema"]["Type"], C>,
): M & HasComputed<C> => {
  // A Proxy, not a copy: effect-machine's methods read private fields of the machine itself.
  const bound = new Map<PropertyKey, unknown>()
  return new Proxy(machine, {
    has: (target, key) => key === ComputedTypeId || Reflect.has(target, key),
    get: (target, key) => {
      if (key === ComputedTypeId) return computed
      if (key === Original) return target
      const value: unknown = Reflect.get(target, key, target)
      if (typeof value !== "function") return value
      let method = bound.get(key)
      if (method === undefined)
        bound.set(key, (method = (value as () => unknown).bind(target)))
      return method
    },
  }) as M & HasComputed<C>
}

/** The machine `withComputed` wrapped, or the machine itself. */
export const original = <M extends object>(machine: M): M =>
  ((machine as { readonly [Original]?: M })[Original] ?? machine) as M

type Derive = (state: unknown) => unknown

/** A machine's computed values, by name, each a function of the state; undefined when it declares none. */
export const computedOf = (
  machine: object,
): Readonly<Record<string, Derive>> | undefined => {
  if (!(ComputedTypeId in machine)) return undefined
  const computed = (
    machine as unknown as Record<typeof ComputedTypeId, Record<string, Derive>>
  )[ComputedTypeId]
  return Object.keys(computed).length === 0 ? undefined : computed
}

/** A computed value as JSON data: what `JSON.stringify` keeps, `null` for what it cannot encode. */
const json = (value: unknown): unknown => {
  try {
    const text = JSON.stringify(value)
    return text === undefined ? null : (JSON.parse(text) as unknown)
  } catch {
    return null
  }
}

/** The computed values of `state`, as JSON data, by name. */
export const encodeComputed = (
  computed: Readonly<Record<string, Derive>>,
  state: unknown,
): { readonly [key: string]: unknown } => {
  const out: Record<string, unknown> = {}
  for (const name of Object.keys(computed))
    out[name] = json(computed[name]!(state))
  return out
}
