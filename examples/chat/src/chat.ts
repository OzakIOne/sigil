import { Schema } from "effect"
import { Event, Machine, State, valueMachine } from "sigil/machine"
import { Port } from "sigil/port"
import { Route, Router } from "sigil/router"
import { ReplyInput, Threads, ThreadView } from "./types.ts"
import { chatPort } from "./wire.ts"

/** The routes: the front page (a chat not started yet) and one thread. */
export const rootRoute = Route.root({
  notFoundComponent: () => "Nothing here.",
  meta: () => ({ title: "sigil chat" }),
})
export const homeRoute = Route.make(rootRoute, { path: "/" })
export const threadRoute = Route.make(rootRoute, {
  path: "t/:id",
  params: { id: Schema.String },
})

/**
 * The list of conversations and where the connection is. The port is its
 * background work, for as long as the app runs: it keeps the connection open
 * on every page. A port message for something else is `$Other`, which no
 * state takes.
 */
export const SidebarState = State({
  Listing: { threads: Threads, link: Port.Status },
})
export const SidebarEvent = Event({
  Received: { threads: Threads },
  Link: { status: Port.Status },
  $Other: {},
})

export const sidebarMachine = Machine.make({
  name: "sidebar",
  state: SidebarState,
  event: SidebarEvent,
  initial: SidebarState.Listing({ threads: [], link: "Connecting" }),
})
  .background(({ self }) =>
    chatPort.listen(self, (message) =>
      message._tag === "Threads"
        ? SidebarEvent.Received({ threads: message.threads })
        : SidebarEvent.$Other,
    ),
  )
  .background(({ self }) =>
    chatPort.status(self, (status) => SidebarEvent.Link({ status })),
  )
  .on(SidebarState.Listing, SidebarEvent.Received, ({ state, event }) =>
    SidebarState.Listing({ ...state, threads: event.threads }),
  )
  .on(SidebarState.Listing, SidebarEvent.Link, ({ state, event }) =>
    SidebarState.Listing({ ...state, link: event.status }),
  )

/**
 * One thread as the server stores it, from the port, for as long as the page
 * shows it; each value is the whole thread, which `project` reconciles by id,
 * so a token changes one text. Opening it asks the server for it (`Watch`):
 * the port sends what changes, and nothing changed since the tab connected.
 */
export const ThreadState = State({
  Loading: { id: Schema.String },
  Shown: { id: Schema.String, view: ThreadView },
})
export const ThreadEvent = Event({ Received: { view: ThreadView }, $Other: {} })

export const threadMachine = Machine.make({
  name: "thread",
  state: ThreadState,
  event: ThreadEvent,
  initial: (id: string) => ThreadState.Loading({ id }),
})
  .background(({ self, state }) =>
    chatPort.listen(self, (message) =>
      message._tag === "Thread" && message.id === state.id
        ? ThreadEvent.Received({ view: message.view })
        : ThreadEvent.$Other,
    ),
  )
  .task(
    ThreadState.Loading,
    ({ state }) => chatPort.send({ _tag: "Watch", threadId: state.id }),
    { onSuccess: () => ThreadEvent.$Other },
  )
  .on(
    [ThreadState.Loading, ThreadState.Shown],
    ThreadEvent.Received,
    ({ state, event }) => ThreadState.Shown({ id: state.id, view: event.view }),
  )

const Bubble = Schema.Struct({ id: Schema.String, text: Schema.String })

const composerFields = {
  /** The thread to send into; null on the front page. */
  threadId: Schema.NullOr(Schema.String),
  /** What is in the field. */
  draft: Schema.String,
  /** What was sent from here: shown under the thread until the server's row has its id. */
  sent: Schema.Array(Bubble),
  error: Schema.NullOr(Schema.String),
}

/**
 * Where a person types. Sending is `Sending`'s task: the field is cleared and
 * the message shows as a bubble at once. The answer comes on the port, keyed
 * by the message's id: `Accepted` (from the front page, with the thread the
 * server made, which `Opening` goes to) or `Refused` (the message goes back
 * in the field, with the reason).
 */
export const ComposerState = State({
  Idle: composerFields,
  Sending: { ...composerFields, id: Schema.String, text: Schema.String },
  Opening: composerFields,
})
export const ComposerEvent = Event({
  Typed: { text: Schema.String },
  Send: { id: Schema.String },
  Sent: { threadId: Schema.String },
  Refused: { message: Schema.String },
  $Other: {},
})

export const composerMachine = Machine.make({
  name: "composer",
  state: ComposerState,
  event: ComposerEvent,
  initial: (threadId: string | null) =>
    ComposerState.Idle({ threadId, draft: "", sent: [], error: null }),
})
  .on(ComposerState.Idle, ComposerEvent.Typed, ({ state, event }) =>
    ComposerState.Idle({ ...state, draft: event.text }),
  )
  // Typing the next message while this one is on its way.
  .on(ComposerState.Sending, ComposerEvent.Typed, ({ state, event }) =>
    ComposerState.Sending({ ...state, draft: event.text }),
  )
  .on(ComposerState.Idle, ComposerEvent.Send, ({ state, event }) => {
    const text = state.draft.trim()
    if (!text) return state
    return ComposerState.Sending({
      ...state,
      id: event.id,
      text,
      draft: "",
      error: null,
      sent: [...state.sent, { id: event.id, text }],
    })
  })
  .spawn(ComposerState.Sending, ({ self, state }) =>
    chatPort.listen(self, (message) =>
      message._tag === "Accepted" && message.id === state.id
        ? ComposerEvent.Sent({ threadId: message.threadId })
        : message._tag === "Refused" && message.id === state.id
          ? ComposerEvent.Refused({ message: message.message })
          : ComposerEvent.$Other,
    ),
  )
  .task(
    ComposerState.Sending,
    ({ state }) =>
      chatPort.send({
        _tag: "Send",
        threadId: state.threadId,
        id: state.id,
        text: state.text,
      }),
    { onSuccess: () => ComposerEvent.$Other },
  )
  .on(ComposerState.Sending, ComposerEvent.Sent, ({ state, event }) => {
    const fields = {
      threadId: event.threadId,
      draft: state.draft,
      sent: state.sent,
      error: null,
    }
    return state.threadId === null
      ? ComposerState.Opening(fields)
      : ComposerState.Idle(fields)
  })
  // The front page's first message made a thread: open it (this page goes).
  .spawn(ComposerState.Opening, ({ state }) =>
    Router.use((router) =>
      router.navigate(threadRoute, { params: { id: state.threadId! } }),
    ),
  )
  .on(ComposerState.Sending, ComposerEvent.Refused, ({ state, event }) =>
    ComposerState.Idle({
      threadId: state.threadId,
      draft: state.draft === "" ? state.text : state.draft,
      sent: state.sent.filter((b) => b.id !== state.id),
      error: event.message,
    }),
  )

/** Stop: a job the server owns is stopped by a message; the thread shows the result. */
export const stopReply = valueMachine({
  name: "stop",
  task: {
    input: ReplyInput,
    run: ({ input }) => chatPort.send({ _tag: "Stop", replyId: input.replyId }),
  },
})

/** Retry a failed reply, or write the last one again. */
export const retryReply = valueMachine({
  name: "retry",
  task: {
    input: ReplyInput,
    run: ({ input }) =>
      chatPort.send({ _tag: "Retry", replyId: input.replyId }),
  },
})
