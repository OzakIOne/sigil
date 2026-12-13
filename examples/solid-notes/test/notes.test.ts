import { it } from "@effect/vitest"
import { Effect } from "effect"
import { KeyValueStore } from "effect/persistence"
import { expect } from "vitest"
import { Router, RouterView } from "sigil/router"
import { label, role, Scene, text } from "sigil/test"
import { app } from "../src/pages.tsx"
import { Notes } from "../src/Notes.ts"

/** The app with an empty store in memory. */
const open = (url = "/") =>
  Scene.make(RouterView(), {
    url,
    layers: [KeyValueStore.layerMemory, Notes.layer, Router.layer(app)],
  })

const titleField = label("Enter a title for your note")
const bodyField = label("Enter the body for your note")
const done = role("menuitem", { name: "Done" })
const sidebar = role("navigation")
const heading = role("heading", { level: 1 })

/** Writes a note through the editor, as a user does. */
const write = Effect.fnUntraced(function* (
  scene: Effect.Success<ReturnType<typeof open>>,
  title: string,
  body: string,
) {
  yield* scene.click(role("menuitem", { name: "New" }))
  yield* scene.type(titleField, title)
  yield* scene.type(bodyField, body)
  yield* scene.click(done)
})

it.effect("an empty app says so", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* scene.expect(text("No notes created yet!")).toBeVisible
    yield* scene.expect(text(/^Click a note on the left/)).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect(
  "new note: the preview follows the draft; Done saves it and shows it",
  () =>
    Effect.gen(function* () {
      const scene = yield* open()
      yield* scene.click(role("menuitem", { name: "New" }))
      yield* scene.expectUrl("/new")
      yield* scene.type(titleField, "Groceries")
      yield* scene.type(bodyField, "Buy **milk**")
      yield* scene.expect(heading).toHaveText("Groceries")
      yield* scene.expect(text("milk")).toHaveText("milk")
      yield* scene.click(done)
      yield* scene.expectUrl("/notes/0")
      yield* scene.expect(heading).toHaveText("Groceries")
      // The body is Markdown, drawn as HTML.
      expect(
        scene.root.querySelector(".note-preview strong")?.textContent,
      ).toBe("milk")
      yield* scene.expect(text("Groceries").in(sidebar)).toBeVisible
      yield* scene.expect(text(/^Last updated on/)).toBeVisible
    }).pipe(Effect.scoped),
)

it.effect("a note needs a title", () =>
  Effect.gen(function* () {
    const scene = yield* open("/new")
    yield* scene.click(done)
    yield* scene.expect(role("alert")).toHaveText("A note needs a title.")
    yield* scene.expectUrl("/new")
  }).pipe(Effect.scoped),
)

it.effect("edit: the sidebar row updates in place and flashes", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* write(scene, "Draft", "text")
    const row = scene.root.querySelector(".sidebar-note-list-item")
    yield* scene.click(role("menuitem", { name: "Edit" }))
    yield* scene.expectUrl("/notes/0/edit")
    yield* scene.expect(titleField).toHaveValue("Draft")
    yield* scene.type(titleField, "Final")
    yield* scene.click(done)
    yield* scene.expectUrl("/notes/0")
    yield* scene.expect(heading).toHaveText("Final")
    yield* scene.expect(text("Final").in(sidebar)).toBeVisible
    const same = scene.root.querySelector(".sidebar-note-list-item")
    expect(same).toBe(row)
    expect(same?.classList.contains("flash")).toBe(true)
  }).pipe(Effect.scoped),
)

it.effect(
  "search: the list filters by title, and says when nothing matches",
  () =>
    Effect.gen(function* () {
      const scene = yield* open()
      yield* write(scene, "Apples", "")
      yield* write(scene, "Pears", "")
      const search = label("Search for a note by title")
      yield* scene.type(search, "pea")
      // The note stays open while searching.
      yield* scene.expectUrl("/notes/1?searchText=pea")
      yield* scene.expect(heading).toHaveText("Pears")
      yield* scene.expect(role("listitem").in(sidebar)).toHaveTexts([/^Pears/])
      yield* scene.type(search, "zz")
      yield* scene.expect(text(`Couldn't find any notes titled "zz".`))
        .toBeVisible
    }).pipe(Effect.scoped),
)

it.effect("a sidebar note opens to show its excerpt", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* write(scene, "Long", "the *excerpt*")
    yield* scene.click(role("button", { name: "Expand" }))
    yield* scene.expect(text("excerpt").in(sidebar)).toBeVisible
    yield* scene.click(role("button", { name: "Collapse" }))
    yield* scene.expect(text("excerpt").in(sidebar)).toBeAbsent
  }).pipe(Effect.scoped),
)

it.effect("delete: the note is gone and the app goes home", () =>
  Effect.gen(function* () {
    const scene = yield* open()
    yield* write(scene, "Temporary", "")
    yield* scene.click(role("menuitem", { name: "Edit" }))
    yield* scene.click(role("menuitem", { name: "Delete" }))
    yield* scene.expectUrl("/")
    yield* scene.expect(text("No notes created yet!")).toBeVisible
    yield* scene.navigate("/notes/0")
    yield* scene.expect(text("Click a note on the left to view something! 🥺"))
      .toBeAbsent
  }).pipe(Effect.scoped),
)

it.effect("an unknown URL goes home", () =>
  Effect.gen(function* () {
    const scene = yield* open("/nowhere/at/all")
    yield* scene.expectUrl("/")
  }).pipe(Effect.scoped),
)
