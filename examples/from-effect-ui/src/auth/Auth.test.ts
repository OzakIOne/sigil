import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Redacted } from "effect"
import { simulate } from "sigil/machine"
import { KeyValueStore } from "effect/persistence"
import { Router, RouterView } from "sigil/router"
import { label, role, Scene, text } from "sigil/test"
import { pages } from "../pages.ts"
import { rootRoute } from "../routes.ts"
import {
  Auth,
  checkEmail,
  checkPassword,
  LoginEvent,
  loginMachine,
} from "./Login.ts"
import { CurrentSession, type Session, SessionStore } from "./Session.ts"

const alice: Session = {
  userId: "1",
  email: "alice@example.com",
  name: "alice",
}

/**
 * The app as main.ts wires it, at `url`, with `stored` already saved
 * (effect/ui: `Router.memory` + `SessionStore` on `KeyValueStore.layerMemory`
 * + `TestHost.layer()`, and `HtmlPlay.make(App, appProps)`).
 */
const app = (url: string, stored: Option.Option<Session> = Option.none()) =>
  Scene.make(RouterView(), {
    url,
    layers: [
      KeyValueStore.layerMemory,
      SessionStore.layer,
      Layer.effectDiscard(
        Option.match(stored, {
          onNone: () => Effect.void,
          onSome: (session) => SessionStore.use((store) => store.set(session)),
        }),
      ),
      CurrentSession.layer,
      Auth.layer,
      Router.layer({ root: rootRoute, pages }),
    ],
  })

const storedSession = SessionStore.use((store) => store.get)
const signInHeading = role("heading", { name: "Sign In" })
const emailField = label("Email")
const passwordField = label("Password")
const submitButton = role("button", { name: "Sign In" })
const submittingButton = role("button", { name: "Signing in..." })

// effect/ui: App.play.test.ts
describe("App (Play)", () => {
  it.effect(
    "a successful login saves the session and lands on the dashboard",
    () =>
      Effect.gen(function* () {
        const scene = yield* app("/auth/login")
        yield* scene.type(emailField, alice.email)
        yield* scene.type(passwordField, "password")
        // effect/ui: `play.click(…)` then `TestClock.adjust("1 second")`; a
        // scene step waits for the task (the 1 s request) on the TestClock.
        yield* scene.click(submitButton)
        yield* scene.expect(text("Welcome back, alice!")).toBeVisible
        assert.deepStrictEqual(
          yield* scene.run(storedSession),
          Option.some(alice),
        )
        yield* scene.expectUrl("/auth/dashboard")
      }).pipe(Effect.scoped),
  )

  it.effect("a stored session redirects from /login to the dashboard", () =>
    Effect.gen(function* () {
      const scene = yield* app("/auth/login", Option.some(alice))
      yield* scene.expect(text("Welcome back, alice!")).toBeVisible
      yield* scene.expectUrl("/auth/dashboard")
    }).pipe(Effect.scoped),
  )

  it.effect("no session redirects /dashboard to the login page", () =>
    Effect.gen(function* () {
      const scene = yield* app("/auth/dashboard")
      yield* scene.expect(signInHeading).toBeVisible
      yield* scene.expectUrl("/auth/login")
    }).pipe(Effect.scoped),
  )

  it.effect("signing out clears the session and lands on the home page", () =>
    Effect.gen(function* () {
      const scene = yield* app("/auth/settings", Option.some(alice))
      yield* scene.click(role("button", { name: "Sign Out" }))
      yield* scene.expect(role("heading", { name: "Welcome to Auth Example" }))
        .toBeVisible
      assert.deepStrictEqual(yield* scene.run(storedSession), Option.none())
      yield* scene.expectUrl("/auth")
    }).pipe(Effect.scoped),
  )

  it.effect(
    "a signed-out navigation to /settings redirects to the login page",
    () =>
      Effect.gen(function* () {
        const scene = yield* app("/auth")
        yield* scene.navigate("/auth/settings")
        yield* scene.expect(signInHeading).toBeVisible
        yield* scene.expectUrl("/auth/login")
      }).pipe(Effect.scoped),
  )
})

// effect/ui: LoginPage.scene.test.ts. effect/ui renders the page alone and
// resolves the request by hand; here it is the page in the app, and the
// request runs on the TestClock.
describe("LoginPage (Scene)", () => {
  it.effect("validates fields on input, enabling submit once valid", () =>
    Effect.gen(function* () {
      const scene = yield* app("/auth/login")
      yield* scene.expect(submitButton).toBeDisabled
      yield* scene.type(emailField, "notanemail")
      yield* scene.expect(text("Please enter a valid email")).toBeVisible
      yield* scene.expect(submitButton).toBeDisabled
      yield* scene.type(emailField, "")
      yield* scene.expect(text("Email is required")).toBeVisible
      yield* scene.type(emailField, alice.email)
      yield* scene.expect(text("✓")).toBeVisible
      yield* scene.type(passwordField, "password")
      yield* scene.expect(submitButton).toBeEnabled
    }).pipe(Effect.scoped),
  )

  it.effect("submitting locks the form while the request runs", () =>
    Effect.gen(function* () {
      const scene = yield* app("/auth/login")
      yield* scene.type(emailField, alice.email)
      yield* scene.type(passwordField, "password")
      yield* scene.click(submitButton, { running: ["login"] })
      yield* scene.expect(submittingButton).toBeDisabled
      yield* scene.expect(emailField).toBeDisabled
      yield* scene.expect(passwordField).toBeDisabled
      yield* scene.settle
      yield* scene.expectUrl("/auth/dashboard")
    }).pipe(Effect.scoped),
  )

  it.effect(
    "failed auth shows the error, focuses the password, and leaves submit disabled until it changes",
    () =>
      Effect.gen(function* () {
        const scene = yield* app("/auth/login")
        yield* scene.type(emailField, alice.email)
        yield* scene.type(passwordField, "wrong")
        yield* scene.click(submitButton)
        yield* scene.expect(
          text("Invalid credentials").in(role("form", { name: "Sign in" })),
        ).toBeVisible
        yield* scene.expect(passwordField).toBeFocused
        yield* scene.expect(submitButton).toBeDisabled
        yield* scene.type(passwordField, "correcthorse")
        yield* scene.expect(submitButton).toBeEnabled
      }).pipe(Effect.scoped),
  )

  it.effect("the password is redacted in the event log", () =>
    Effect.gen(function* () {
      const scene = yield* app("/auth/login")
      yield* scene.type(passwordField, "hunter2")
      const transition = yield* scene.expectLog("transition", {
        detail: { event: "ChangedPassword" },
      })
      const detail = transition.detail as {
        readonly fields: { readonly value: unknown }
      }
      assert.strictEqual(detail.fields.value, "<redacted>")
    }).pipe(Effect.scoped),
  )
})

// The invalid-submit case: effect/ui's scene sends the Form's `Submitted`
// with `childEmit`, as the button is disabled. Here it is the machine's event.
describe("login machine (Story)", () => {
  it.effect(
    "an invalid submit shows every field's error and requests nothing",
    () =>
      Effect.gen(function* () {
        const { finalState } = yield* simulate(loginMachine, [
          LoginEvent.ChangedEmail({ value: "" }),
          LoginEvent.Submitted,
        ])
        assert.strictEqual(finalState._tag, "Editing")
        assert.deepStrictEqual(checkEmail(finalState.form), {
          _tag: "Invalid",
          error: "Email is required",
        })
        assert.deepStrictEqual(checkPassword(finalState.form), {
          _tag: "Invalid",
          error: "Password is required",
        })
      }),
  )

  it.effect(
    "a valid submit goes to Submitting; a second submit is not taken",
    () =>
      Effect.gen(function* () {
        const { states } = yield* simulate(loginMachine, [
          LoginEvent.ChangedEmail({ value: alice.email }),
          LoginEvent.ChangedPassword({ value: Redacted.make("password") }),
          LoginEvent.Submitted,
          LoginEvent.Submitted,
        ])
        assert.deepStrictEqual(
          states.map((state) => state._tag),
          ["Editing", "Editing", "Editing", "Submitting"],
        )
      }),
  )
})
