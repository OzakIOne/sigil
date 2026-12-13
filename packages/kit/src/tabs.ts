import { Context, Effect, Schema, Stream, SubscriptionRef } from "effect"
import { Event, Machine, State } from "effect-machine"
import { anatomy, Elements, type Handle } from "sigil/machine"

/**
 * Tabs with automatic activation: arrow keys, Home and End move focus and
 * select. The selected value is state data, so there is no "selected but not
 * in the list" combination to guard against.
 */

export const TabsState = State({ Ready: { value: Schema.String } })
export type TabsState = typeof TabsState.Type

export const TabsEvent = Event({
  Select: { value: Schema.String },
  Move: { by: Schema.Literals(["next", "previous", "first", "last"]) },
})
export type TabsEvent = typeof TabsEvent.Type

export interface TabsInput {
  readonly values: ReadonlyArray<string>
  /** The tab selected first; the first value by default. To control the selection, send `Select`. */
  readonly defaultValue?: string
  readonly loop?: boolean
  readonly onValueChange?: (value: string) => void
}

/** The options a tabs actor reads while it runs; `current` reads the latest props. */
export class TabsOptions extends Context.Service<
  TabsOptions,
  { readonly current: () => TabsInput }
>()("@sigil/kit/TabsOptions") {}

/** What every renderer's `useMachine` takes for a tabs actor. */
export const setup = (input: TabsInput | (() => TabsInput)) => {
  const current = typeof input === "function" ? input : () => input
  return {
    name: "tabs",
    input: { value: current().defaultValue ?? current().values[0] ?? "" },
    provide: Context.make(TabsOptions, { current }),
  }
}

export const parts = anatomy("tabs", ["root", "list", "trigger", "content"])

const select = (state: TabsState, value: string) =>
  TabsOptions.useSync(({ current }) =>
    value === state.value || !current().values.includes(value)
      ? state
      : TabsState.Ready({ value }),
  )

export const machine = Machine.make({
  state: TabsState,
  event: TabsEvent,
  initial: (input: { readonly value: string }) => TabsState.Ready(input),
})
  .on(TabsState.Ready, TabsEvent.Select, ({ state, event }) =>
    select(state, event.value),
  )
  .on(TabsState.Ready, TabsEvent.Move, ({ state, event }) =>
    TabsOptions.use(({ current }) => {
      const { values, loop = true } = current()
      const index = values.indexOf(state.value)
      const last = values.length - 1
      const target =
        event.by === "first"
          ? 0
          : event.by === "last"
            ? last
            : event.by === "next"
              ? index === last
                ? loop
                  ? 0
                  : last
                : index + 1
              : index === 0
                ? loop
                  ? last
                  : 0
                : index - 1
      return select(state, values[target]!)
    }),
  )
  // Reports each new selection (not the initial one) from state changes, like Dialog's onOpenChange.
  .background(({ self }) =>
    TabsOptions.use(({ current }) =>
      SubscriptionRef.changes(self.state).pipe(
        Stream.map((state) => state.value),
        Stream.drop(1),
        Stream.changes,
        Stream.runForEach((value) =>
          Effect.sync(() => current().onValueChange?.(value)),
        ),
      ),
    ),
  )
  // Keyboard navigation: when focus is on one of these tabs, it follows the selection. Read from state
  // changes, so it works whenever the renderer delivers the event, and never steals focus from elsewhere.
  .background(({ self }) =>
    Elements.use((elements) =>
      Effect.callback<never>(() => {
        const unsubscribe = self.client.subscribe((state) => {
          if (typeof document === "undefined") return
          const active = document.activeElement
          if (active === null || !active.id.startsWith(elements.id("trigger-")))
            return
          elements.get(`trigger-${state.value}`)?.focus()
        })
        return Effect.sync(unsubscribe)
      }),
    ),
  )

const keys: Record<string, "next" | "previous" | "first" | "last"> = {
  ArrowRight: "next",
  ArrowLeft: "previous",
  Home: "first",
  End: "last",
}

export const connect = (tabs: Handle<TabsState, TabsEvent>) => {
  const { elements } = tabs
  const value = () => tabs.state().value
  return {
    value,
    select: (next: string) => tabs.send.Select({ value: next }),
    root: () => ({ ...parts.root }),
    list: () => ({
      ...parts.list,
      role: "tablist",
      onKeyDown: (event: {
        readonly key: string
        readonly preventDefault: () => void
      }) => {
        const by = keys[event.key]
        if (by === undefined) return
        event.preventDefault()
        tabs.send.Move({ by })
      },
    }),
    trigger: (item: string) => () => ({
      ...parts.trigger,
      id: elements.id(`trigger-${item}`),
      role: "tab",
      type: "button",
      "aria-selected": value() === item ? "true" : "false",
      "aria-controls": elements.id(`content-${item}`),
      tabindex: value() === item ? "0" : "-1",
      "data-state": value() === item ? "active" : "inactive",
      onClick: () => tabs.send.Select({ value: item }),
    }),
    content: (item: string) => () => ({
      ...parts.content,
      id: elements.id(`content-${item}`),
      role: "tabpanel",
      "aria-labelledby": elements.id(`trigger-${item}`),
      hidden: value() !== item,
    }),
  }
}
