import { Context, Effect } from "effect"
import {
  type ActorRef,
  Machine as EffectMachine,
  type MachineType,
} from "effect-machine"
import {
  type HTMLAttributes,
  type ReactNode,
  createContext,
  createElement,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import {
  Elements,
  type Handle,
  makeElements,
  makeSenders,
  type Tagged,
  type UseMachineOptions,
} from "sigil/machine"
import { type Accessor, owner, untrack, watch } from "sigil/signal"

/**
 * React adapter for sigil: sigil accessors and effect-machine actors become
 * external stores read through `useSyncExternalStore`, and the kit's DOM-flavoured prop bags are
 * renamed to React props by `normalizeProps`.
 */

const ServicesContext = createContext<Context.Context<never>>(Context.empty())

/** Provides the Effect services machine effects run with. */
export const SigilProvider = (props: {
  readonly services: Context.Context<never>
  readonly children?: ReactNode
}): ReactNode =>
  createElement(ServicesContext, { value: props.services }, props.children)

/**
 * Reads a sigil accessor (a machine handle's `select`, a `computed`) and
 * re-renders when it changes. The value is
 * cached, so an accessor returning a fresh object per call does not loop.
 * Pass a stable accessor: a new one resubscribes.
 */
export const useSignal = <A>(accessor: Accessor<A>): A => {
  const store = useMemo(() => {
    let value = untrack(accessor)
    return {
      get: () => value,
      subscribe: (notify: () => void) =>
        owner((dispose) => {
          let first = true
          watch(() => {
            const next = accessor()
            if (first) {
              first = false
              return
            }
            if (Object.is(next, value)) return
            value = next
            notify()
          })
          return dispose
        }, undefined),
    }
  }, [accessor])
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

/** Any effect-machine machine with states `S`, events `E`, services `R` and input `I`. */
/* eslint-disable typescript/no-explicit-any -- schema-definition and output slots vary per machine */
type AnyMachine<S extends Tagged, E extends Tagged, R, I> = MachineType<
  S,
  E,
  R,
  any,
  any,
  I,
  any
>
/* eslint-enable typescript/no-explicit-any */

/**
 * Runs an effect-machine actor for the component's lifetime and returns the
 * handle the kit's `connect` functions take. Options are sigil's
 * (`input`, `provide`, `id`, `name`); the actor runs with the
 * `SigilProvider` services, `options.provide` and its `Elements`, whose
 * ids come from `useId()`. StrictMode's dev remount stops the actor and
 * starts a fresh one. `send` keeps its identity while the actor runs.
 * Controlled props are events: send them from a `useEffect`, such as
 * `dialog.setOpen(open)`.
 */
export const useMachine = <
  S extends Tagged,
  E extends Tagged,
  R,
  I = void,
  P = never,
>(
  machine: AnyMachine<S, E, R, I>,
  options: UseMachineOptions<I, P> = {},
): Handle<S, E> => {
  const services = useContext(ServicesContext)
  const reactId = useId()
  const [elements] = useState(() =>
    makeElements(options.name ?? "machine", options.id ?? reactId),
  )
  const start = (): ActorRef<S, E> =>
    Effect.runSyncWith(
      Context.add(
        Context.merge(
          services,
          (options.provide ?? Context.empty()) as Context.Context<never>,
        ),
        Elements,
        elements,
      ) as Context.Context<R>,
    )(
      Effect.gen(function* () {
        const actor = yield* EffectMachine.spawn(
          machine as AnyMachine<S, E, R, void>,
          { input: options.input } as never,
        )
        yield* actor.start
        return actor
      }),
    )
  const ref = useRef<{ actor: ActorRef<S, E>; stopped: boolean } | null>(null)
  ref.current ??= { actor: start(), stopped: false }
  const [, restarted] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    if (ref.current!.stopped) {
      ref.current = { actor: start(), stopped: false }
      restarted()
    }
    const running = ref.current!
    return () => {
      running.stopped = true
      running.actor.client.stop()
    }
  }, [])
  const { actor } = ref.current
  const state = useSyncExternalStore(
    actor.client.subscribe,
    actor.client.getSnapshot,
    actor.client.getSnapshot,
  )
  const send = useMemo(
    () => makeSenders<E>(machine.eventSchema, actor.client.send),
    [actor],
  )
  return {
    state: () => state,
    send,
    matches: (...tags) => tags.includes(state._tag as S["_tag"]),
    actor,
    elements,
  }
}

const renames: Record<string, string> = {
  tabindex: "tabIndex",
  class: "className",
  for: "htmlFor",
  readonly: "readOnly",
}

/** What `normalizeProps` returns: spreadable on any intrinsic element. */
export type NormalizedProps<T extends Element> = HTMLAttributes<T> & {
  readonly type?: "button" | "submit" | "reset"
  readonly htmlFor?: string
  readonly readOnly?: boolean
}

/** Maps a kit prop bag (DOM attribute names) to React props, dropping `undefined`. */
export const normalizeProps = <T extends Element = HTMLElement>(
  bag: object,
): NormalizedProps<T> => {
  const props: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(bag)) {
    if (value !== undefined) props[renames[key] ?? key] = value
  }
  return props as NormalizedProps<T>
}
