import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { Port } from "sigil/port"
import { Replay } from "sigil/replay"
import { Router, RouterView } from "sigil/router"
import { role, Scene, text } from "sigil/test"
import { chat } from "../src/Chat.ts"
import { backend } from "../src/backend.ts"
import { pages, rootRoute } from "../src/routes.tsx"
import { Session } from "../src/Session.ts"

/** The notes app as main.tsx wires it, in memory at `url`. */
const notesApp = (url: string) =>
  Scene.make(RouterView(), {
    url,
    layers: [
      Replay.layer,
      Session.layer,
      Port.app(chat).layer,
      backend.pipe(Layer.provide(HttpRouter.layer)),
      Router.layer({ root: rootRoute, pages }),
    ],
  })

it.effect("Add note is disabled while it saves, then adds one note", () =>
  Effect.gen(function* () {
    const scene = yield* notesApp("/notes")
    const notes = role("listitem").in(role("complementary"))
    yield* scene
      .expect(notes)
      .toHaveTexts(["Signals", "Statecharts", "Routing"])
    yield* scene.click(role("button", { name: "Add note" }), {
      running: ["add-note"],
    })
    const adding = role("button", { name: "Adding…" })
    yield* scene.expect(adding).toBeDisabled
    const second = yield* Effect.flip(scene.click(adding))
    expect(second.message).toMatch(/is disabled/)
    yield* scene.settle
    yield* scene.expect(role("button", { name: "Add note" })).toBeEnabled
    yield* scene
      .expect(notes)
      .toHaveTexts(["Signals", "Statecharts", "Routing", "Note 4"])
  }).pipe(Effect.scoped),
)

it.effect("admin redirects to sign in, comes back, and signs out", () =>
  Effect.gen(function* () {
    const scene = yield* notesApp("/admin")
    yield* scene.expectUrl("/login?redirect=%2Fadmin")
    yield* scene.expect(role("heading")).toHaveText("Sign in")
    yield* scene.type(role("textbox"), "grace")
    yield* scene.click(role("button", { name: "Sign in" }))
    yield* scene.expectUrl("/admin")
    yield* scene.expect(role("heading")).toHaveText("Admin")
    yield* scene.expect(text(/^Signed in as grace\./)).toBeVisible
    yield* scene.click(role("button", { name: "Sign out" }))
    yield* scene.expect(role("heading")).toHaveText("Sign in")
    // Signed out: the guard sends the admin page to sign in again.
    yield* scene.navigate("/admin")
    yield* scene.expectUrl("/login?redirect=%2Fadmin")
  }).pipe(Effect.scoped),
)
