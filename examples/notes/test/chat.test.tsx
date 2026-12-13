import { it } from "@effect/vitest"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { Port } from "sigil/port"
import { Replay, Recording } from "sigil/replay"
import { History, Router, RouterView } from "sigil/router"
import { acrossTabs, chat } from "../src/Chat.ts"
import { backend } from "../src/backend.ts"
import { pages, rootRoute } from "../src/routes.tsx"
import { Session } from "../src/Session.ts"

/** The notes app as main.tsx wires it, in memory at `url`, its chat port carried over `channel`. */
const app = (url: string, channel: string) => {
  const ports = Port.app(chat)
  const tabs = new BroadcastChannel(channel)
  const disconnect = acrossTabs(ports.ports.chat, tabs, "a new tab")
  const layer = backend.pipe(
    Layer.provide(HttpRouter.layer),
    Layer.provideMerge(Layer.mergeAll(Session.layer, History.layerMemory(url))),
    Layer.provideMerge(ports.layer),
    Layer.provideMerge(Layer.fresh(Replay.layer)),
    Layer.provideMerge(EventLog.layer()),
    Layer.provideMerge(
      Layer.effectDiscard(
        Effect.addFinalizer(() =>
          Effect.sync(() => {
            disconnect()
            tabs.close()
          }),
        ),
      ),
    ),
  )
  return layer
}

const mountApp = Effect.gen(function* () {
  const container = document.createElement("div")
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  const router = yield* Layer.build(
    Router.layer({ root: rootRoute, pages }),
  ).pipe(Effect.map(Context.get(Router)))
  yield* render(RouterView(), container).pipe(
    Effect.provideService(Router, router),
  )
  yield* router.settled
  return { container, router }
})

const until = Effect.fnUntraced(function* (f: () => boolean) {
  for (let i = 0; i < 200 && !f(); i++) yield* Effect.sleep(10)
  expect(f()).toBe(true)
})

const lines = (container: HTMLElement) =>
  [...container.querySelectorAll('main [aria-label="Messages"] li')].map(
    (li) => li.textContent,
  )

const say = (container: HTMLElement, text: string) => {
  container.querySelector<HTMLInputElement>('[aria-label="Message"]')!.value =
    text
  container.querySelector("main form")!.dispatchEvent(new Event("submit"))
}

const JsonRecording = Schema.fromJsonString(Recording)

it.live(
  "the chat talks to another tab through its port, and replays into a fresh app",
  () =>
    Effect.gen(function* () {
      // The other tab: a BroadcastChannel of the same name.
      const other = new BroadcastChannel("notes-chat-test")
      const heard: Array<unknown> = []
      other.onmessage = (event) => heard.push(event.data)
      yield* Effect.addFinalizer(() => Effect.sync(() => other.close()))

      const first = yield* Effect.gen(function* () {
        const { container } = yield* mountApp
        yield* until(
          () => container.querySelector("h1")?.textContent === "Chat",
        )
        // The app said it joined.
        yield* until(() => heard.length === 1)
        expect(heard[0]).toEqual({ _tag: "Joined", who: "a new tab" })

        other.postMessage({ _tag: "Said", from: "bob", text: "hi" })
        yield* until(() => lines(container).length === 1)
        expect(lines(container)).toEqual(["bob: hi"])

        say(container, "hello bob")
        yield* until(() => lines(container).length === 2)
        expect(lines(container)).toEqual(["bob: hi", "guest: hello bob"])
        yield* until(() => heard.length === 2)
        expect(heard[1]).toEqual({
          _tag: "Said",
          from: "guest",
          text: "hello bob",
        })

        // What the other tab sends that the Schema rejects never shows.
        other.postMessage({ _tag: "Said", from: "eve" })
        other.postMessage({ _tag: "Joined", who: "carol" })
        yield* until(() => lines(container).length === 3)
        expect(lines(container)).toEqual([
          "bob: hi",
          "guest: hello bob",
          "carol joined",
        ])
        const log = yield* EventLog
        expect(
          log
            .entries()
            .filter((entry) => entry.kind === "diagnostic")
            .map((entry) => entry.name),
        ).toEqual(["SIGIL_PORT_REJECTED"])
        return {
          main: container.querySelector("main")!.innerHTML,
          json: yield* Schema.encodeEffect(JsonRecording)(
            (yield* Replay).recording(),
          ),
        }
      }).pipe(Effect.scoped, Effect.provide(app("/chat", "notes-chat-test")))

      // A fresh app at home, on its own channel: the session shows the chat as it was.
      const sent = heard.length
      yield* Effect.gen(function* () {
        const { container, router } = yield* mountApp
        expect(container.querySelector("h1")?.textContent).toBe("Home")
        const replay = yield* Replay
        yield* replay.load(
          yield* Schema.decodeEffect(JsonRecording)(first.json),
        )
        expect(router.location().pathname).toBe("/chat")
        expect(lines(container)).toEqual([
          "bob: hi",
          "guest: hello bob",
          "carol joined",
        ])
        expect(container.querySelector("main")!.innerHTML).toBe(first.main)
        // Travelling ran no task: nothing was said again.
        yield* Effect.sleep(30)
        expect(heard.length).toBe(sent)
        yield* replay.resume
      }).pipe(Effect.scoped, Effect.provide(app("/", "notes-chat-fresh")))
    }).pipe(Effect.scoped),
)
