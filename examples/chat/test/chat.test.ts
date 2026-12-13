import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { simulate } from "sigil/machine"
import { expect } from "vitest"
import { Router, RouterView } from "sigil/router"
import { role, Scene, text } from "sigil/test"
import { ComposerEvent, composerMachine, rootRoute } from "../src/chat.ts"
import { chatRoutes } from "../src/server.ts"
import { ANSWER, FAILURE_WORD, makeStore, tokens } from "../src/store.ts"
import { layerChat } from "../src/wire.ts"
import { inProcess } from "./wire.ts"
import { pages } from "../src/pages.tsx"

const PACE = 40

/** The chat's server (its real routes, in this process): its jobs run with the test's services, so the TestClock paces the model. */
const server = Layer.unwrap(
  Effect.gen(function* () {
    const services = yield* Effect.context<never>()
    return inProcess(
      chatRoutes(makeStore({ fork: Effect.runForkWith(services), pace: PACE })),
    )
  }),
)

const open = (url = "/") =>
  Scene.make(RouterView(), {
    url,
    layers: [server, layerChat, Router.layer({ root: rootRoute, pages })],
  })

const field = role("textbox", { name: "Message" })
const reply = role("listitem").in(role("list", { name: "Messages" }))
/** Lets the model send `n` more tokens. */
const tokensOf = (n: number) => n * PACE

it.effect("the first message makes a thread, and the reply streams in", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* scene.type(field, "What is the pattern?")
    yield* scene.press("Enter", field)
    yield* scene.expectUrl("/t/t1")
    yield* scene.expect(role("heading", { name: "What is the pattern?" }))
      .toBeVisible
    yield* scene.expect(role("link", { name: "What is the pattern?" }))
      .toBeVisible
    yield* scene.advance(tokensOf(3))
    yield* scene.expect(text(tokens(ANSWER).slice(0, 3).join("").trim()))
      .toBeVisible
    yield* scene.expect(role("button", { name: "Stop" })).toBeVisible
    yield* scene.advance(tokensOf(tokens(ANSWER).length))
    yield* scene.expect(role("button", { name: "Regenerate" })).toBeVisible
    yield* scene.expect(
      text(
        "That is the whole pattern. Closing the tab does not stop the reply.",
      ),
    ).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect(
  "a thread opened later shows at once, and the list says it is connected",
  () =>
    Effect.gen(function* () {
      const scene = yield* open()
      yield* scene.expect(role("status")).toBeAbsent
      yield* scene.type(field, "First")
      yield* scene.press("Enter", field)
      yield* scene.advance(tokensOf(tokens(ANSWER).length + 1))
      yield* scene.click(role("link", { name: "New chat" }))
      yield* scene.expectUrl("/")
      // Nothing changes in the thread now: the page asks for it (Watch).
      yield* scene.click(role("link", { name: "First" }))
      yield* scene.expect(role("heading", { name: "First" })).toBeVisible
      yield* scene.expect(role("button", { name: "Regenerate" })).toBeVisible
      yield* scene.navigate("/t/nope")
      yield* scene.expect(role("heading", { name: "No such conversation" }))
        .toBeVisible
    }).pipe(Effect.scoped),
)

it.effect("Stop keeps what arrived", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* scene.type(field, "Tell me")
    yield* scene.press("Enter", field)
    yield* scene.advance(tokensOf(4))
    yield* scene.click(role("button", { name: "Stop" }))
    yield* scene.expect(text("Stopped")).toBeVisible
    yield* scene.advance(tokensOf(10))
    yield* scene.expect(text(tokens(ANSWER).slice(0, 4).join("").trim()))
      .toBeVisible
    yield* scene.expect(role("button", { name: "Send" })).toBeEnabled
  }).pipe(Effect.scoped),
)

it.effect("a failed reply keeps its part, and Retry writes it again", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* scene.type(field, `please ${FAILURE_WORD}`)
    yield* scene.press("Enter", field)
    yield* scene.advance(tokensOf(14))
    yield* scene.expect(text("The model stopped answering")).toBeVisible
    yield* scene.click(role("button", { name: "Retry" }))
    yield* scene.advance(tokensOf(tokens(ANSWER).length + 1))
    yield* scene.expect(role("button", { name: "Regenerate" })).toBeVisible
    yield* scene
      .expect(reply)
      .toHaveTexts(["please crash", /That is the whole pattern/])
  }).pipe(Effect.scoped),
)

it.effect("sending while a reply is written is not possible", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* scene.type(field, "one")
    yield* scene.press("Enter", field)
    yield* scene.expect(role("button", { name: "Send" })).toBeDisabled
  }).pipe(Effect.scoped),
)

it.effect("a refused message goes back in the field, with the reason", () =>
  Effect.gen(function* () {
    const result = yield* simulate(
      composerMachine,
      [
        ComposerEvent.Typed({ text: "hello" }),
        ComposerEvent.Send({ id: "m1" }),
        ComposerEvent.Typed({ text: "" }),
        ComposerEvent.Refused({ message: "No such conversation" }),
      ],
      { input: "t9" },
    )
    expect(result.states.map((s) => s._tag)).toEqual([
      "Idle",
      "Idle",
      "Sending",
      "Sending",
      "Idle",
    ])
    const last = result.finalState
    expect(last.draft).toBe("hello")
    expect(last.sent).toEqual([])
    expect(last.error).toBe("No such conversation")
  }),
)
