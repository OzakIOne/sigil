import { Effect } from "effect"
import { SecureRandom } from "effect/crypto"
import { For, Show } from "sigil/render"
import { type Projected, useMachine } from "sigil/machine"
import { Link, Outlet, Route } from "sigil/router"
import {
  composerMachine,
  homeRoute,
  retryReply,
  rootRoute,
  sidebarMachine,
  stopReply,
  threadMachine,
  threadRoute,
} from "./chat.ts"
import { type Block, blocksOf, unfence } from "./markdown.ts"
import type { Message } from "./types.ts"

const mintId = () =>
  SecureRandom.uuidV4Unsafe().replaceAll("-", "").slice(0, 16)

/** The frame: the list of conversations, live, beside the page, and where the connection is. */
const RootLayout = Effect.fnUntraced(function* () {
  const sidebar = yield* useMachine(sidebarMachine, {
    tools: { events: { Received: false, Link: false } },
  })
  const threads = sidebar.project((state) => state.threads)
  const link = sidebar.select((state) => state.link)
  return (
    <div class="app">
      <nav class="sidebar" aria-label="Conversations">
        <Link class="new-chat" to={homeRoute}>
          New chat
        </Link>
        <Show when={() => link() !== "Open"}>
          <p class="link" role="status">
            {() =>
              link() === "Reconnecting"
                ? "Reconnecting… replies go on on the server"
                : "Connecting…"
            }
          </p>
        </Show>
        <ul class="threads">
          <For each={threads}>
            {(thread) => (
              <li class={() => (thread.generating ? "writing" : "")}>
                <Link to={threadRoute} params={{ id: thread.id }}>
                  {() => thread.title}
                </Link>
              </li>
            )}
          </For>
        </ul>
      </nav>
      <main class="main">
        <Outlet />
      </main>
    </div>
  )
})

/** The field and its bubbles: what a person typed, theirs until the server has it. */
const ComposerView = (props: {
  readonly composer: {
    readonly state: () => {
      readonly _tag: "Idle" | "Sending" | "Opening"
      readonly draft: string
      readonly error: string | null
    }
    readonly send: {
      readonly Typed: (fields: { readonly text: string }) => void
      readonly Send: (fields: { readonly id: string }) => void
    }
  }
  readonly busy: () => boolean
}) => (
  <div class="composer">
    <Show when={() => props.composer.state().error !== null}>
      <p class="error" role="alert">
        {() => props.composer.state().error}
      </p>
    </Show>
    <form
      onSubmit={(e) => {
        e.preventDefault()
        props.composer.send.Send({ id: mintId() })
      }}
    >
      <textarea
        rows="2"
        placeholder="Message"
        aria-label="Message"
        value={() => props.composer.state().draft}
        onInput={(e) =>
          props.composer.send.Typed({
            text: (e.target as HTMLTextAreaElement).value,
          })
        }
        onKeyDown={(e: KeyboardEvent) => {
          // Enter sends; Shift+Enter is a new line.
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault()
            ;(e.target as HTMLTextAreaElement).form!.requestSubmit()
          }
        }}
      />
      <button
        type="submit"
        disabled={() => props.busy() || props.composer.state()._tag !== "Idle"}
      >
        Send
      </button>
    </form>
  </div>
)

/** The front page: a conversation that has not started. */
const HomePage = Effect.fnUntraced(function* () {
  const composer = yield* useMachine(composerMachine, {
    input: null,
  })
  return (
    <article class="thread empty">
      <header class="thread-head">
        <h1>New chat</h1>
        <p class="muted">
          Replies are written by the server. Close the tab while one is being
          written, or open the thread in two tabs.
        </p>
      </header>
      <ol class="messages" aria-label="Messages">
        <For each={() => composer.state().sent}>
          {(bubble) => (
            <li class="message user pending">
              <p>{bubble.text}</p>
            </li>
          )}
        </For>
      </ol>
      <ComposerView composer={composer} busy={() => false} />
    </article>
  )
})

// One block of markdown: the element is chosen by its kind, and its text updates inside it.
const BlockView = (block: Projected<Block>) => () =>
  block.kind === "pre" ? (
    <pre>
      <code>{() => unfence(block.text)}</code>
    </pre>
  ) : block.kind === "li" ? (
    <p class="bullet">{() => block.text.slice(2)}</p>
  ) : (
    <p>{() => block.text}</p>
  )

type Row = Message & { readonly blocks: ReadonlyArray<Block> }

const ThreadPage = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof threadRoute>,
) {
  const id = match.params.id
  const thread = yield* useMachine(threadMachine, { input: id })
  const composer = yield* useMachine(composerMachine, {
    input: id,
  })
  const stop = yield* useMachine(stopReply)
  const retry = yield* useMachine(retryReply)
  // Each message with its blocks: a token changes the text of the last block, nothing else.
  const view = thread.project((state) => ({
    title: state._tag === "Shown" ? (state.view.thread?.title ?? null) : "",
    messages:
      state._tag === "Shown"
        ? state.view.messages.map((m): Row => ({
            ...m,
            blocks: blocksOf(m.id, m.text),
          }))
        : [],
  }))
  const seen = thread.select((state) =>
    state._tag === "Shown" ? state.view.messages.map((m) => m.id) : [],
  )
  const busy = thread.select(
    (state) =>
      state._tag === "Shown" &&
      state.view.messages.some((m) => m.status === "generating"),
  )
  const bubbles = () =>
    composer.state().sent.filter((bubble) => !seen().includes(bubble.id))

  const MessageView = (message: Projected<Row>) => (
    <li
      class={() => `message ${message.role} ${message.status}`}
      data-id={message.id}
    >
      {message.role === "user" ? (
        <p>{() => message.text}</p>
      ) : (
        <>
          <div class="md">
            <For each={() => message.blocks}>{BlockView}</For>
          </div>
          <footer class="message-foot">
            {() =>
              message.status === "generating" ? (
                <>
                  <span class="typing" aria-label="Writing" />
                  <button
                    type="button"
                    onClick={() => stop.run({ replyId: message.id })}
                  >
                    Stop
                  </button>
                </>
              ) : message.status === "stopped" ? (
                <span class="muted">Stopped</span>
              ) : message.status === "failed" ? (
                <>
                  <span class="error">{message.error ?? ""}</span>
                  <button
                    type="button"
                    class="again"
                    onClick={() => retry.run({ replyId: message.id })}
                  >
                    Retry
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  class="again"
                  onClick={() => retry.run({ replyId: message.id })}
                >
                  Regenerate
                </button>
              )
            }
          </footer>
        </>
      )}
    </li>
  )

  return (
    <article class="thread">
      <header class="thread-head">
        <h1>{() => view().title ?? "No such conversation"}</h1>
      </header>
      <ol class="messages" aria-label="Messages">
        <For each={() => view().messages}>{MessageView}</For>
        <For each={bubbles}>
          {(bubble) => (
            <li class="message user pending" data-id={bubble.id}>
              <p>{bubble.text}</p>
            </li>
          )}
        </For>
      </ol>
      <ComposerView composer={composer} busy={busy} />
    </article>
  )
})

export const pages = [
  Route.page(rootRoute, RootLayout),
  Route.page(homeRoute, HomePage),
  Route.page(threadRoute, ThreadPage),
]
