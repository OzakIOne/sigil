import { Context, Effect, Exit, Scope } from "effect"
import {
  type HTMLAttributes,
  type ReactNode,
  createContext,
  createElement,
  useContext,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"
import {
  Actor,
  type Handle,
  type Machine,
  type Tagged,
  type UseMachineOptions,
} from "sigil/machine"
import { makeElements, makeSenders } from "sigil/host"
import { domEffects, keyPress } from "sigil/dom"
import { type Binding, HostEffects } from "sigil/render"
import { type Accessor, untrack, watch } from "sigil/signal"
import { owner } from "sigil/host"

/**
 * React adapter for sigil: sigil accessors and machines become external
 * stores read through `useSyncExternalStore`, and the kit's bindings become
 * React DOM props (`normalizeProps`) or React Native props
 * (`normalizeNativeProps`).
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

/**
 * One `useMachine`'s actor, started when React subscribes (after the
 * component commits) and stopped when it unsubscribes: a render React throws
 * away starts nothing. Until it starts, and after it stops, the state is the
 * machine's initial one and sends are dropped.
 */
class Store<S extends Tagged, E extends Tagged> {
  snapshot: S
  running:
    | {
        readonly scope: Scope.Closeable
        readonly send: Record<string, (fields?: object) => void>
      }
    | undefined = undefined
  readonly start: () => {
    readonly scope: Scope.Closeable
    readonly handle: Handle<S, E>
  }
  constructor(start: Store<S, E>["start"], initial: S) {
    this.start = start
    this.snapshot = initial
  }
  getSnapshot = (): S => this.snapshot
  subscribe = (notify: () => void): (() => void) => {
    const { scope, handle } = this.start()
    this.running = {
      scope,
      send: handle.send as unknown as Record<string, (fields?: object) => void>,
    }
    const stop = owner((dispose) => {
      watch(() => {
        const next = handle.state()
        if (next === this.snapshot) return
        this.snapshot = next
        notify()
      })
      return dispose
    }, undefined)
    return () => {
      stop()
      this.running = undefined
      Effect.runFork(Scope.close(scope, Exit.void))
    }
  }
  /** Sends `event` to the running actor through its sender. */
  send = (event: E): void => {
    this.running?.send[event._tag]?.(event)
  }
}

/**
 * Runs a machine in sigil's actor for the component's lifetime and returns
 * the handle the kit's `connect` functions take. It is `Actor.make`: the
 * event log, the replay and WebMCP see it when their services are in the
 * `SigilProvider`'s. Options are sigil's (`input`, `provide`, `id`); the
 * actor runs with the `SigilProvider` services, `options.provide`, its
 * `Elements`, whose ids come from `useId()`, and the browser's `HostEffects`
 * unless the provider's services hold another host's. It starts once the
 * component commits (a render React discards starts nothing), and
 * StrictMode's dev remount stops it and starts a fresh one. `send` keeps its
 * identity. Controlled props are events: send them from a `useEffect`, such
 * as `dialog.setOpen(open)`; a change the parent wants to hear about is read
 * the same way (`useEffect` on `api.open()`).
 */
export const useMachine = <M extends Machine.AnyMachine, P = never>(
  machine: M,
  options: UseMachineOptions<Machine.InputOf<M>, P> = {},
): Handle<Machine.StateOf<M>, Machine.EventOf<M>> => {
  type S = Machine.StateOf<M>
  type E = Machine.EventOf<M>
  const services = useContext(ServicesContext)
  const reactId = useId()
  const id = options.id ?? reactId
  const [elements] = useState(() => makeElements(machine.name, id))
  const [store] = useState(
    () =>
      new Store<S, E>(
        () => {
          const scope = Scope.makeUnsafe()
          const handle = Effect.runSyncWith(
            Context.add(
              Context.merge(
                services,
                (options.provide ?? Context.empty()) as Context.Context<never>,
              ),
              HostEffects,
              Context.getOrElse(services, HostEffects, () => domEffects),
            ),
          )(
            Effect.provideService(
              Actor.make(machine, {
                ...options,
                id,
              }) as unknown as Effect.Effect<Handle<S, E>, never, Scope.Scope>,
              Scope.Scope,
              scope,
            ),
          )
          return { scope, handle }
        },
        machine.initialOf(options.input as Machine.InputOf<M>),
      ),
  )
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  )
  const [send] = useState(() => makeSenders<E>(machine.eventSchema, store.send))
  return {
    state: () => state,
    send,
    matches: (tag) => state._tag === tag,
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
