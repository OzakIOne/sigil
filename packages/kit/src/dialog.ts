import { Context, Effect, Schema, Stream, SubscriptionRef } from "effect"
import { Event, Machine, State } from "effect-machine"
import { anatomy, Elements, type Handle } from "sigil/machine"
import { focusFirst, listen, trapFocus, whenVisible } from "./dom.ts"

/**
 * Dialog behaviour with no markup: open state, dismissal (Escape, pointer
 * outside), focus moved in on open and back to the trigger on close, a focus
 * trap and an optional auto-close timer. All of it is work owned by the
 * `Open` state, so leaving `Open` interrupts it.
 */

export const DialogState = State({ Closed: {}, Open: {} })
export type DialogState = typeof DialogState.Type

export const DialogEvent = Event({
  Open: {},
  Close: {},
  Toggle: {},
  Dismiss: { reason: Schema.Literals(["escape", "outside"]) },
})
export type DialogEvent = typeof DialogEvent.Type

export interface DialogInput {
  /** Open on start. To control the dialog, send `Open` and `Close` when your prop changes. */
  readonly defaultOpen?: boolean
  readonly modal?: boolean
  readonly closeOnEscape?: boolean
  readonly closeOnOutsideClick?: boolean
  /** Closes the dialog on its own after this many milliseconds. */
  readonly autoCloseMs?: number
  readonly onOpenChange?: (open: boolean) => void
}

/** The options a dialog actor reads while it runs; `current` reads the latest props. */
export class DialogOptions extends Context.Service<
  DialogOptions,
  { readonly current: () => DialogInput }
>()("@sigil/kit/DialogOptions") {}

/** What every renderer's `useMachine` takes for a dialog actor, and what `connect` reads. */
export const setup = (input: DialogInput | (() => DialogInput)) => {
  const current = typeof input === "function" ? input : () => input
  return {
    name: "dialog",
    current,
    input: { open: current().defaultOpen ?? false },
    provide: Context.make(DialogOptions, { current }),
  }
}

export const parts = anatomy("dialog", [
  "trigger",
  "backdrop",
  "content",
  "title",
  "description",
  "closeTrigger",
])

const whileOpen = Effect.gen(function* () {
  const options = (yield* DialogOptions).current()
  const elements = yield* Elements
  const actor = yield* OpenActor
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => elements.get("trigger")?.focus()),
  )
  const dismiss = (reason: "escape" | "outside") =>
    actor.send(DialogEvent.Dismiss({ reason }))
  yield* Effect.all(
    [
      whenVisible(() => elements.get("content")).pipe(Effect.map(focusFirst)),
      options.closeOnEscape === false
        ? Effect.void
        : listen(document, "keydown", (event) => {
            if (event.key === "Escape") dismiss("escape")
          }),
      options.closeOnOutsideClick === false
        ? Effect.void
        : listen(document, "pointerdown", (event) => {
            const target = event.target as Node | null
            if (
              elements.get("content")?.contains(target) === true ||
              elements.get("trigger")?.contains(target) === true
            )
              return
            dismiss("outside")
          }),
      options.modal === false
        ? Effect.void
        : trapFocus(() => elements.get("content")),
      options.autoCloseMs === undefined
        ? Effect.void
        : Effect.sleep(options.autoCloseMs).pipe(
            Effect.andThen(Effect.sync(() => actor.send(DialogEvent.Close))),
          ),
    ],
    { concurrency: "unbounded", discard: true },
  )
})

/** The running dialog's synchronous `send`, for listeners inside its `Open` work. */
class OpenActor extends Context.Service<
  OpenActor,
  { readonly send: (event: DialogEvent) => void }
>()("@sigil/kit/DialogOpenActor") {}

export const machine = Machine.make({
  state: DialogState,
  event: DialogEvent,
  initial: (input: { readonly open: boolean }) =>
    input.open ? DialogState.Open : DialogState.Closed,
})
  .on(DialogState.Closed, DialogEvent.Open, () => DialogState.Open)
  .on(DialogState.Closed, DialogEvent.Toggle, () => DialogState.Open)
  .on(DialogState.Open, DialogEvent.Close, () => DialogState.Closed)
  .on(DialogState.Open, DialogEvent.Toggle, () => DialogState.Closed)
  .on(DialogState.Open, DialogEvent.Dismiss, () => DialogState.Closed)
  .spawn(DialogState.Open, ({ self }) =>
    Effect.provideService(whileOpen, OpenActor, { send: self.client.send }),
  )
  // Reports each change of open/closed (not the initial state) for the actor's lifetime, so stopping the actor reports nothing.
  .background(({ self }) =>
    DialogOptions.use(({ current }) =>
      SubscriptionRef.changes(self.state).pipe(
        Stream.map((state) => state._tag === "Open"),
        Stream.drop(1),
        Stream.changes,
        Stream.runForEach((open) =>
          Effect.sync(() => current().onOpenChange?.(open)),
        ),
      ),
    ),
  )

/** Turns a running dialog into props, one function per anatomy part. */
export const connect = (
  dialog: Handle<DialogState, DialogEvent>,
  options: { readonly current: () => DialogInput },
) => {
  const { elements } = dialog
  const isOpen = () => dialog.matches("Open")
  const state = () => (isOpen() ? "open" : "closed")
  return {
    open: isOpen,
    /** Makes the dialog match a controlled `open` prop: send it when the prop changes. */
    setOpen: (open: boolean) =>
      open ? dialog.send.Open() : dialog.send.Close(),
    trigger: () => ({
      ...parts.trigger,
      id: elements.id("trigger"),
      type: "button",
      "aria-haspopup": "dialog",
      "aria-expanded": isOpen() ? "true" : "false",
      "aria-controls": elements.id("content"),
      "data-state": state(),
      onClick: () => dialog.send.Toggle(),
    }),
    backdrop: () => ({
      ...parts.backdrop,
      hidden: !isOpen(),
      "data-state": state(),
    }),
    content: () => ({
      ...parts.content,
      id: elements.id("content"),
      role: "dialog",
      tabindex: "-1",
      "aria-modal": options.current().modal === false ? undefined : "true",
      "aria-labelledby": elements.id("title"),
      "aria-describedby": elements.id("description"),
      hidden: !isOpen(),
      "data-state": state(),
    }),
    title: () => ({ ...parts.title, id: elements.id("title") }),
    description: () => ({
      ...parts.description,
      id: elements.id("description"),
    }),
    closeTrigger: () => ({
      ...parts.closeTrigger,
      type: "button",
      "aria-label": "Close",
      onClick: () => dialog.send.Close(),
    }),
  }
}
