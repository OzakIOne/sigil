import { Cause, Effect, Exit, Fiber } from "effect"
import type { Message, SendInput, ThreadSummary, ThreadView } from "./types.ts"

/**
 * The server's threads, and generation as a job. Sending a message stores
 * the prompt and an empty reply, starts a job and returns: the job belongs to
 * the store, not to the request, so it runs to its end whether or not anyone
 * is watching, and writes the reply into the thread as it arrives. Every
 * reader reads what is stored and is told when it changes: a closed tab
 * loses nothing, and two tabs see the same reply being written.
 *
 * Jobs are Effects forked with `fork`: `Effect.runFork` on the dev server,
 * the test's runtime in tests (so the TestClock drives the model).
 */

export const ANSWER = `Streaming a reply takes three pieces: a job that writes it, a store that keeps it, and a stream that tells every reader.

- each token is one write to the stored reply
- every tab reads the same reply, so two tabs agree
- Stop interrupts the job, and what arrived is kept

\`\`\`ts
const thread = Machine.make({ state, event, initial })
  .background(({ self }) => follow(self))
\`\`\`

That is the whole pattern. Closing the tab does not stop the reply.`

/** The answer as the model sends it: a word and the whitespace after it. */
export const tokens = (text: string): Array<string> =>
  text.match(/\S+\s*|\s+/g) ?? []

/** A message containing this word fails part-way, the first time it is asked. */
export const FAILURE_WORD = "crash"

/** Refused by the store: the message is for the person who asked. */
export class Refusal {
  readonly _tag = "Refusal"
  readonly message: string
  constructor(message: string) {
    this.message = message
  }
}

interface StoredThread {
  readonly id: string
  title: string
  messages: Array<Message>
}

export interface Store {
  readonly threads: () => ReadonlyArray<ThreadSummary>
  readonly thread: (id: string) => ThreadView
  /** Stores the prompt and starts the reply; returns the thread. */
  readonly send: (input: SendInput) => { readonly threadId: string } | Refusal
  readonly stop: (replyId: string) => void
  /** Writes the last reply again (Retry on a failed one, Regenerate on a finished one). */
  readonly retry: (replyId: string) => Refusal | undefined
  readonly subscribe: (listener: () => void) => () => void
}

export const makeStore = (options: {
  readonly fork: <A>(effect: Effect.Effect<A>) => Fiber.Fiber<A>
  /** Milliseconds between tokens. */
  readonly pace?: number
}): Store => {
  const pace = options.pace ?? 40
  const threads = new Map<string, StoredThread>()
  const running = new Map<string, Fiber.Fiber<void>>()
  const failed = new Set<string>()
  const listeners = new Set<() => void>()
  let ids = 0
  const changed = () => {
    for (const listener of Array.from(listeners)) listener()
  }
  const summary = (thread: StoredThread): ThreadSummary => ({
    id: thread.id,
    title: thread.title,
    generating: thread.messages.some((m) => m.status === "generating"),
  })
  const update = (
    thread: StoredThread,
    id: string,
    f: (message: Message) => Message,
  ) => {
    thread.messages = thread.messages.map((m) => (m.id === id ? f(m) : m))
    changed()
  }

  const start = (thread: StoredThread, replyId: string) => {
    const prompt =
      thread.messages.findLast((m) => m.role === "user")?.text ?? ""
    const fails =
      new RegExp(`\\b${FAILURE_WORD}\\b`, "i").test(prompt) &&
      !failed.has(prompt)
    if (fails) failed.add(prompt)
    const job = Effect.gen(function* () {
      let sent = 0
      for (const token of tokens(ANSWER)) {
        yield* Effect.sleep(pace)
        if (fails && sent++ === 12)
          return yield* Effect.fail("The model stopped answering")
        update(thread, replyId, (m) => ({ ...m, text: m.text + token }))
      }
    }).pipe(
      // A finalizer: it runs when Stop interrupts the job too.
      Effect.onExit((exit) =>
        Effect.sync(() => {
          running.delete(replyId)
          update(thread, replyId, (m) =>
            Exit.isSuccess(exit)
              ? { ...m, status: "complete" }
              : Cause.hasInterruptsOnly(exit.cause)
                ? { ...m, status: "stopped" }
                : {
                    ...m,
                    status: "failed",
                    error: "The model stopped answering",
                  },
          )
        }),
      ),
      // The failure is in the thread now.
      Effect.ignore,
    )
    running.set(replyId, options.fork(job))
  }

  return {
    threads: () => [...threads.values()].map(summary).reverse(),
    thread: (id) => {
      const thread = threads.get(id)
      return thread === undefined
        ? { thread: null, messages: [] }
        : { thread: summary(thread), messages: thread.messages }
    },
    send: ({ threadId, id, text }) => {
      const prompt = text.trim()
      if (!prompt) return new Refusal("A message can't be empty")
      let thread = threadId === null ? undefined : threads.get(threadId)
      if (threadId !== null && thread === undefined)
        return new Refusal("No such conversation")
      if (thread?.messages.some((m) => m.id === id))
        return { threadId: thread.id } // a retry of a send that landed
      if (thread?.messages.some((m) => m.status === "generating"))
        return new Refusal("Wait for the reply before sending again")
      if (thread === undefined) {
        thread = {
          id: `t${++ids}`,
          title: prompt.split("\n")[0]!.slice(0, 60),
          messages: [],
        }
        threads.set(thread.id, thread)
      }
      const replyId = `${id}-reply`
      thread.messages = [
        ...thread.messages,
        { id, role: "user", text: prompt, status: "complete" },
        { id: replyId, role: "assistant", text: "", status: "generating" },
      ]
      changed()
      start(thread, replyId)
      return { threadId: thread.id }
    },
    stop: (replyId) => {
      const fiber = running.get(replyId)
      if (fiber !== undefined) options.fork(Fiber.interrupt(fiber))
    },
    retry: (replyId) => {
      const thread = [...threads.values()].find(
        (t) => t.messages.at(-1)?.id === replyId,
      )
      if (thread === undefined)
        return new Refusal("Only the last reply can be written again")
      if (running.has(replyId)) return new Refusal("It is being written")
      update(thread, replyId, (m) => {
        const { error, ...rest } = m
        void error // the error of the last run goes with it
        return { ...rest, text: "", status: "generating" }
      })
      start(thread, replyId)
      return undefined
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
