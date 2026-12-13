import { Context } from "effect"
import type { ActorRef } from "effect-machine"

/**
 * The renderer side of state machines. Machines themselves are
 * `effect-machine` machines: Schema states and events, transitions, and
 * work owned by a state (`.spawn`, `.task`, `.timeout`) that is interrupted
 * when the state is left. sigil adds what a UI needs around a running actor:
 * stable element ids, an anatomy, and a renderer-neutral handle.
 */

export interface Tagged {
  readonly _tag: string
}

/**
 * Stable DOM ids and element lookup for one actor's parts. Machine work that
 * touches the DOM (focus, dismissal) reads it as a service, so the machine
 * stays independent of the renderer that provides it.
 */
export class Elements extends Context.Service<
  Elements,
  {
    readonly id: (part: string) => string
    readonly get: (part: string) => HTMLElement | null
  }
>()("sigil/machine/Elements") {}

let instances = 0

/** Elements for a new actor; `base` defaults to `<name>-<n>`. */
export const makeElements = (
  name: string,
  base: string = `${name}-${++instances}`,
): Elements["Service"] => {
  const id = (part: string) => `${base}:${part}`
  return Elements.of({
    id,
    get: (part) =>
      typeof document === "undefined"
        ? null
        : document.getElementById(id(part)),
  })
}

/**
 * What `connect` functions read: the renderer-neutral face of a running
 * actor. Each renderer makes `state()` reactive its own way (a signal in
 * sigil, a `useSyncExternalStore` snapshot in React, the Model in effect/ui),
 * so one `connect` serves every renderer.
 */
export interface Handle<S extends Tagged, E extends Tagged> {
  readonly state: () => S
  /** One sender per event: `send.Open()`, `send.Typed({ name })`. */
  readonly send: Senders<E>
  readonly matches: (...tags: ReadonlyArray<S["_tag"]>) => boolean
  readonly actor: ActorRef<S, E>
  readonly elements: Elements["Service"]
}

/** An event's fields: its string keys but `_tag`. */
export type EventFields<X> = {
  readonly [
    P in keyof X as P extends "_tag" | `~${string}`
      ? never
      : P extends string
        ? P
        : never
  ]: X[P]
}

/**
 * The senders of events `E`, one per tag. Tags starting with `$` are a
 * machine's own (a value machine's work) and are not sent from outside.
 */
export type Senders<E extends Tagged> = {
  readonly [
    K in E["_tag"] as K extends `$${string}` ? never : K
  ]: keyof EventFields<Extract<E, { readonly _tag: K }>> extends never
    ? () => void
    : (fields: EventFields<Extract<E, { readonly _tag: K }>>) => void
}

/**
 * Builds the senders of a machine's events from its event Schema: each
 * makes the event with the Schema's constructor and gives it to `send`.
 */
export const makeSenders = <E extends Tagged>(
  events: { readonly variants: object },
  send: (event: E) => void,
): Senders<E> => {
  const constructors = events as unknown as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(events.variants)
      .filter((tag) => !tag.startsWith("$"))
      .map((tag) => {
        const make = constructors[tag]
        return [
          tag,
          typeof make === "function"
            ? (fields?: object) =>
                send((make as (f: object) => E)(fields ?? {}))
            : () => send(make as E),
        ]
      }),
  ) as Senders<E>
}

/** Anatomy: the named parts of a component, stamped with data-component/data-part. */
export const anatomy = <const Parts extends ReadonlyArray<string>>(
  name: string,
  parts: Parts,
) =>
  Object.fromEntries(
    parts.map((part) => [part, { "data-component": name, "data-part": part }]),
  ) as {
    readonly [K in Parts[number]]: {
      readonly "data-component": string
      readonly "data-part": K
    }
  }
