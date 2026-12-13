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
import { domEffects, keyPress } from "sigil/dom"
import { type Binding, HostEffects } from "sigil/render"
import { type Accessor, owner, untrack, watch } from "sigil/signal"

/**
 * React adapter for sigil: sigil accessors and effect-machine actors become
 * external stores read through `useSyncExternalStore`, and the kit's bindings become React DOM
 * props (`normalizeProps`) or React Native props (`normalizeNativeProps`).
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
 * `SigilProvider` services, `options.provide`, its `Elements`, whose
 * ids come from `useId()`, and the browser's `HostEffects` unless the
 * provider's services hold another host's. StrictMode's dev remount stops the actor and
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
): Handle<S, E> & { readonly actor: ActorRef<S, E> } => {
  const services = useContext(ServicesContext)
  const reactId = useId()
  const [elements] = useState(() =>
    makeElements(options.name ?? "machine", options.id ?? reactId),
  )
  const start = (): ActorRef<S, E> =>
    Effect.runSyncWith(
      Context.add(
        Context.add(
          Context.merge(
            services,
            (options.provide ?? Context.empty()) as Context.Context<never>,
          ),
          HostEffects,
          Context.getOrElse(services, HostEffects, () => domEffects),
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

const flag = (value: boolean | undefined) =>
  value === undefined ? undefined : value

/** What `normalizeProps` returns: spreadable on any intrinsic element. */
export type NormalizedProps<T extends Element> = HTMLAttributes<T> & {
  readonly type?: "button"
}

const defined = <P extends object>(props: Record<string, unknown>): P => {
  for (const key in props) if (props[key] === undefined) delete props[key]
  return props as P
}

/**
 * A binding as React DOM props: WAI-ARIA attributes, `data-component`,
 * `data-part`, `data-state`, `tabIndex`, `onClick` for `onPress` and
 * `onKeyDown` for `onKey` (its `true` cancels the browser's default). A part
 * with `onPress` is a `<button>`: it gets `type="button"`.
 */
export const normalizeProps = <T extends Element = HTMLElement>(
  binding: Binding,
): NormalizedProps<T> => {
  const { onPress, onKey } = binding
  return defined({
    id: binding.id,
    "data-component": binding.component,
    "data-part": binding.part,
    "data-state": binding.state,
    type: onPress === undefined ? undefined : "button",
    role: binding.role === "button" ? undefined : binding.role,
    "aria-label": binding.label,
    "aria-labelledby": binding.labelledBy,
    "aria-describedby": binding.describedBy,
    "aria-controls": binding.controls,
    "aria-expanded": flag(binding.expanded),
    "aria-selected": flag(binding.selected),
    "aria-pressed": flag(binding.pressed),
    "aria-modal": binding.modal === true ? true : undefined,
    "aria-haspopup": binding.popup,
    "aria-orientation": binding.orientation,
    hidden: binding.hidden === true ? true : undefined,
    tabIndex:
      binding.tabStop === undefined ? undefined : binding.tabStop ? 0 : -1,
    onClick: onPress === undefined ? undefined : () => onPress(),
    onKeyDown:
      onKey === undefined
        ? undefined
        : (event: { readonly nativeEvent: KeyboardEvent }) => {
            if (onKey(keyPress(event.nativeEvent)))
              event.nativeEvent.preventDefault()
          },
  })
}

/** What `normalizeNativeProps` returns: React Native's `role`, `aria-*`, `id`, `focusable`, `onPress`. */
export interface NativeProps {
  readonly id?: string
  readonly testID?: string
  readonly role?: string
  readonly "aria-label"?: string
  readonly "aria-labelledby"?: string
  readonly "aria-describedby"?: string
  readonly "aria-controls"?: string
  readonly "aria-expanded"?: boolean
  readonly "aria-selected"?: boolean
  readonly "aria-pressed"?: boolean
  readonly "aria-modal"?: boolean
  readonly "aria-haspopup"?: "dialog"
  readonly "aria-orientation"?: "horizontal" | "vertical"
  readonly focusable?: boolean
  readonly style?: { readonly display: "none" }
  readonly onPress?: () => void
  readonly onKeyDown?: (event: { readonly nativeEvent: KeyboardEvent }) => void
}

/**
 * A binding as React Native props (`View`, `Pressable`): `role` and the
 * `aria-*` props React Native reads, `id`, `testID` (the part's name),
 * `focusable` for a tab stop, and `onPress`; a hidden part gets
 * `display: "none"`. react-native-web renders them as the web's attributes;
 * `onKey` becomes `onKeyDown` where the platform has keys (the web).
 */
export const normalizeNativeProps = (binding: Binding): NativeProps => {
  const { onPress, onKey } = binding
  return defined({
    id: binding.id,
    testID: binding.part,
    role: binding.role,
    "aria-label": binding.label,
    "aria-labelledby": binding.labelledBy,
    "aria-describedby": binding.describedBy,
    "aria-controls": binding.controls,
    "aria-expanded": binding.expanded,
    "aria-selected": binding.selected,
    "aria-pressed": binding.pressed,
    "aria-modal": binding.modal === true ? true : undefined,
    "aria-haspopup": binding.popup,
    "aria-orientation": binding.orientation,
    focusable: binding.tabStop,
    style: binding.hidden === true ? { display: "none" } : undefined,
    onPress,
    onKeyDown:
      onKey === undefined
        ? undefined
        : (event: { readonly nativeEvent: KeyboardEvent }) => {
            if (onKey(keyPress(event.nativeEvent)))
              event.nativeEvent.preventDefault()
          },
  })
}
