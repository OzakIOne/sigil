import { it } from "@effect/vitest"
import { Effect } from "effect"
import { role, text } from "sigil/test"
import { app } from "./app.ts"

const users = role("listitem").in(role("list", { name: "Users" }))

it.effect("users sort, filter and page through the URL", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/users")
    yield* scene
      .expect(users)
      .toHaveTexts([
        "Chelsey Dietrich",
        "Clementina DuBuque",
        "Clementine Bauch",
        "Dennis Schulist",
      ])
    yield* scene.expect(role("status")).toHaveText("Page 1 of 3")
    yield* scene.click(role("button", { name: "Next" }))
    yield* scene.expectUrl("/dashboard/users?page=2")
    yield* scene
      .expect(users)
      .toHaveTexts([
        "Ervin Howell",
        "Glenna Reichert",
        "Kurtis Weissnat",
        "Leanne Graham",
      ])
    yield* scene.select(role("combobox"), "email")
    yield* scene.expectUrl("/dashboard/users?sortBy=email&page=2")
    // Sorted by email now (the select's own value is checked in Chrome: happy-dom loses it on remount).
    yield* scene
      .expect(users)
      .toHaveTexts([
        "Clementine Bauch",
        "Clementina DuBuque",
        "Ervin Howell",
        "Nicholas Runolfsdottir",
      ])
    yield* scene.type(role("textbox"), "cle")
    yield* scene
      .expect(users)
      .toHaveTexts(["Clementine Bauch", "Clementina DuBuque"])
    yield* scene.expect(role("status")).toHaveText("Page 1 of 1")
    // The field kept its focus while each key rewrote the URL.
    yield* scene.expect(role("textbox")).toBeFocused
  }).pipe(Effect.scoped),
)

it.effect(
  "links below the users list keep its search; a user link opens the user",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/dashboard/users?filterBy=%22er%22")
      yield* scene.click(role("link", { name: "Ervin Howell" }))
      yield* scene.expectUrl("/dashboard/users/user?filterBy=er&userId=2")
      yield* scene.expect(role("heading", { name: "Ervin Howell" })).toBeVisible
      yield* scene.expect(text("shanna@melissa.tv")).toBeVisible
      yield* scene.expect(role("textbox")).toHaveValue("er")
      // The dashboard's Users link keeps it too (the route retains it).
      yield* scene
        .expect(role("link", { name: "Users" }))
        .toHaveAttribute("href", "/dashboard/users?filterBy=er")
      yield* scene.navigate("/dashboard/users/user?userId=42")
      yield* scene.expect(role("alert")).toHaveText("Nothing here.")
    }).pipe(Effect.scoped),
)

it.effect("the profile is guarded: login comes back, logout leaves", () =>
  Effect.gen(function* () {
    const scene = yield* app("/")
    yield* scene.click(role("link", { name: "Profile" }))
    yield* scene.expectUrl("/login?redirect=%2Fprofile")
    yield* scene.expect(text("You must log in!")).toBeVisible
    yield* scene.expect(role("button", { name: "Login" })).toBeDisabled
    yield* scene.type(role("textbox", { name: "Username" }), "tanner")
    yield* scene.click(role("button", { name: "Login" }))
    yield* scene.expectUrl("/profile")
    yield* scene.expect(text("tanner")).toBeVisible
    yield* scene.click(role("button", { name: "Log out" }))
    yield* scene.expectUrl("/login?redirect=%2Fprofile")
    yield* scene.navigate("/login")
    yield* scene.expect(text("You must log in!")).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect("the login page shows who is logged in", () =>
  Effect.gen(function* () {
    const scene = yield* app("/login")
    yield* scene.type(role("textbox", { name: "Username" }), "ada")
    yield* scene.click(role("button", { name: "Login" }))
    yield* scene.expectUrl("/")
    yield* scene.click(role("link", { name: "Login" }))
    yield* scene.expect(text(/^Logged in as/)).toHaveText("Logged in as ada")
    yield* scene.click(role("button", { name: "Log out" }))
    yield* scene.expect(text("You must log in!")).toBeVisible
  }).pipe(Effect.scoped),
)
