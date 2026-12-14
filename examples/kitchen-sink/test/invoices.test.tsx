import { it } from "@effect/vitest"
import { Effect } from "effect"
import { Router } from "sigil/router"
import { role, text } from "sigil/test"
import { app } from "./app.ts"

const invoices = role("listitem").in(role("list", { name: "Invoices" }))
const newInvoice = role("form", { name: "New invoice" })

it.effect(
  "creating an invoice is pending, then the list and summary reload",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/dashboard/invoices")
      yield* scene.type(
        role("textbox", { name: "Title" }).in(newInvoice),
        "Brand book",
      )
      yield* scene.click(role("button", { name: "Create" }), {
        running: ["create-invoice"],
      })
      yield* scene.expect(role("button", { name: "Creating…" })).toBeDisabled
      yield* scene.expect(role("textbox", { name: "Title" }).in(newInvoice))
        .toBeDisabled
      yield* scene.settle
      yield* scene
        .expect(role("status").in(newInvoice))
        .toHaveText("Created #9!")
      yield* scene.expect(
        role("listitem", { name: "#9 - Brand book" }).in(
          role("list", { name: "Invoices" }),
        ),
      ).toBeVisible
      yield* scene.click(role("link", { name: "Summary" }))
      yield* scene.expect(text(/total invoices/)).toHaveText("9 total invoices")
    }).pipe(Effect.scoped),
)

it.effect("a refused create shows its failure and adds nothing", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/invoices")
    yield* scene.type(
      role("textbox", { name: "Title" }).in(newInvoice),
      "an error",
    )
    yield* scene.click(role("button", { name: "Create" }))
    yield* scene
      .expect(role("alert").in(newInvoice))
      .toHaveText("Failed to create.")
    yield* scene.expect(role("button", { name: "Create" })).toBeEnabled
    yield* scene
      .expect(invoices)
      .toHaveTexts(
        Array.from({ length: 8 }, (_, i) => new RegExp(`^#${i + 1} `)),
      )
  }).pipe(Effect.scoped),
)

it.effect("editing an invoice saves it, and the list shows the new title", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/invoices/2")
    const title = role("textbox", { name: "Title" })
    yield* scene.expect(title).toHaveValue("Hosting renewal")
    yield* scene.type(title, "Hosting 2027")
    yield* scene.expect(text("Unsaved changes")).toBeVisible
    yield* scene.click(role("button", { name: "Save" }), {
      running: ["invoice-editor"],
    })
    yield* scene.expect(role("button", { name: "Saving…" })).toBeDisabled
    yield* scene.settle
    yield* scene.expect(text("Saved!")).toBeVisible
    yield* scene.expect(text("Unsaved changes")).toBeAbsent
    yield* scene.expect(role("link", { name: "#2 - Hosting 2027" })).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect("a refused save keeps the draft and says so", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/invoices/2")
    yield* scene.type(role("textbox", { name: "Title" }), "error here")
    yield* scene.click(role("button", { name: "Save" }))
    yield* scene.expect(role("alert")).toHaveText("Failed to save.")
    yield* scene
      .expect(role("textbox", { name: "Title" }))
      .toHaveValue("error here")
    yield* scene.expect(role("link", { name: "#2 - Hosting renewal" }))
      .toBeVisible
  }).pipe(Effect.scoped),
)

it.effect(
  "the invoice shows before its slow activity, which loads beside it",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/dashboard/invoices")
      yield* scene.click(role("link", { name: "#4 - SEO audit" }))
      // The page committed after the invoice load; the 2 s activity is still loading.
      yield* scene
        .expect(role("textbox", { name: "Title" }))
        .toHaveValue("SEO audit")
      const activity = role("region", { name: "Activity" })
      yield* scene.expect(text("Loading activity…").in(activity)).toBeVisible
      // Deferred, it starts beside the invoice's loader (500 ms, the sandbox's delay): 2 s from the click, 1.5 s from the commit.
      // Settling does not wait for deferred data, so the clock is moved by hand.
      yield* scene.advance("1499 millis")
      yield* scene.expect(text("Loading activity…").in(activity)).toBeVisible
      yield* scene.advance("1 millis")
      yield* scene
        .expect(role("listitem").in(activity))
        .toHaveTexts([
          "Invoice #4: reminder 1 sent",
          "Invoice #4: reminder 2 sent",
          "Invoice #4: reminder 3 sent",
        ])
    }).pipe(Effect.scoped),
)

it.effect("notes live in the URL", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/invoices/1")
    yield* scene.click(role("link", { name: "Show notes" }))
    yield* scene.expectUrl("/dashboard/invoices/1?showNotes=true")
    yield* scene.type(role("textbox", { name: "Notes" }), "call them")
    yield* scene.expectUrl(
      "/dashboard/invoices/1?showNotes=true&notes=call+them",
    )
    yield* scene.click(role("link", { name: "Close notes" }))
    yield* scene.expect(role("textbox", { name: "Notes" })).toBeAbsent
    // Opening a URL with notes shows them.
    yield* scene.navigate(
      "/dashboard/invoices/1?showNotes=true&notes=from+a+link",
    )
    yield* scene
      .expect(role("textbox", { name: "Notes" }))
      .toHaveValue("from a link")
  }).pipe(Effect.scoped),
)

it.effect("leaving with unsaved changes asks first", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/invoices/3")
    // Clean: a link leaves at once.
    yield* scene.click(role("link", { name: "#1 - Website redesign" }))
    yield* scene.expectUrl("/dashboard/invoices/1")
    yield* scene.type(role("textbox", { name: "Title" }), "Website v2")
    yield* scene.click(role("link", { name: "Users" }))
    const ask = role("alertdialog", { name: "Unsaved changes" })
    yield* scene.expect(ask).toBeVisible
    yield* scene.expectUrl("/dashboard/invoices/1")
    yield* scene.click(role("button", { name: "Stay" }).in(ask))
    yield* scene.expect(ask).toBeAbsent
    yield* scene
      .expect(role("textbox", { name: "Title" }))
      .toHaveValue("Website v2")
    // Back asks too, and staying puts the entry back.
    yield* scene.run(Router.use((router) => router.back))
    yield* scene.expect(ask).toBeVisible
    yield* scene.click(role("button", { name: "Stay" }).in(ask))
    yield* scene.expectUrl("/dashboard/invoices/1")
    yield* scene
      .expect(role("textbox", { name: "Title" }))
      .toHaveValue("Website v2")
    // Notes only change the search: not asked.
    yield* scene.click(role("link", { name: "Show notes" }))
    yield* scene.expect(ask).toBeAbsent
    yield* scene.expectUrl("/dashboard/invoices/1?showNotes=true")
    yield* scene.click(role("link", { name: "Users" }))
    yield* scene.click(role("button", { name: "Leave" }).in(ask))
    yield* scene.expectUrl("/dashboard/users")
    yield* scene.expect(role("list", { name: "Users" })).toBeVisible
    // The blocker went with the page: links work again.
    yield* scene.click(role("link", { name: "Invoices" }))
    yield* scene.expectUrl("/dashboard/invoices")
  }).pipe(Effect.scoped),
)
