import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { Router } from "sigil/router"
import { role, text } from "sigil/test"
import { app } from "./app.ts"

const main = role("navigation", { name: "Main" })
const link = (name: string) => role("link", { name }).in(main)

it.effect("home, the dashboard summary and its nested tabs", () =>
  Effect.gen(function* () {
    const scene = yield* app("/")
    yield* scene.expect(role("heading", { name: "Welcome Home!" })).toBeVisible
    yield* scene.click(link("Dashboard"))
    yield* scene.expectUrl("/dashboard")
    yield* scene.expect(text(/total invoices/)).toHaveText("8 total invoices")
    yield* scene
      .expect(link("Dashboard"))
      .toHaveAttribute("data-status", "active")
    const tabs = role("navigation", { name: "Dashboard" })
    yield* scene.click(role("link", { name: "Invoices" }).in(tabs))
    yield* scene.expect(role("heading", { name: "Create a new invoice" }))
      .toBeVisible
    // "Summary" is exact: active on /dashboard only, unlike the tab below it.
    yield* scene
      .expect(role("link", { name: "Invoices" }).in(tabs))
      .toHaveAttribute("data-status", "active")
    yield* scene
      .expect(role("link", { name: "Summary" }).in(tabs))
      .toHaveAttribute("data-status", null)
    // The dashboard layout stays while its child changes.
    yield* scene.expect(role("heading", { name: "Dashboard" })).toBeVisible
    yield* scene
      .expect(role("listitem").in(role("list", { name: "Invoices" })))
      .toHaveTexts([
        "#1 - Website redesign",
        "#2 - Hosting renewal",
        "#3 - Logo pack",
        "#4 - SEO audit",
        "#5 - Support retainer",
        "#6 - Mobile app sprin",
        "#7 - Copywriting",
        "#8 - Data migration",
      ])
  }).pipe(Effect.scoped),
)

it.effect("pathless layouts wrap their children without a URL segment", () =>
  Effect.gen(function* () {
    const scene = yield* app("/")
    yield* scene.click(link("Pathless Layout A"))
    yield* scene.expectUrl("/route-a")
    yield* scene.expect(text("Pathless layout")).toBeVisible
    yield* scene.expect(text("I'm A")).toBeVisible
    yield* scene.click(link("Pathless Layout B"))
    yield* scene.expect(text("I'm B")).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect("a code-split page loads its module on first visit", () =>
  Effect.gen(function* () {
    const scene = yield* app("/")
    yield* scene.click(link("Expensive"))
    yield* scene.expect(text(/code-split/)).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect(
  "unknown URLs and missing invoices render not found inside the shell",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/nowhere")
      yield* scene.expect(role("alert")).toHaveText("Nothing here.")
      yield* scene.expect(role("heading", { name: "Kitchen Sink" })).toBeVisible
      yield* scene.navigate("/dashboard/invoices/99")
      yield* scene
        .expect(role("alert"))
        .toHaveText("That invoice does not exist.")
      // The invoices layout above it stays.
      yield* scene.expect(role("list", { name: "Invoices" })).toBeVisible
    }).pipe(Effect.scoped),
)

it.effect("a bad search value falls back to its default", () =>
  Effect.gen(function* () {
    const scene = yield* app("/dashboard/users?sortBy=age&page=-3")
    yield* scene.expect(role("combobox")).toHaveValue("name")
    yield* scene.expect(role("status")).toHaveText("Page 1 of 3")
  }).pipe(Effect.scoped),
)

it.effect(
  "the pending component shows only for loads slower than pendingMs",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/dashboard/invoices")
      const spinner = role("status", { name: "Loading" })
      const row = (name: string) =>
        role("listitem", { name: new RegExp(`^${name}`) })
      // 300 ms: the old page stays, no spinner; the row marks itself
      // (TanStack's `<MatchRoute pending>`), and the link is pending.
      yield* scene.click(role("link", { name: "#2 - Hosting renewal" }), {
        until: "pending",
      })
      yield* scene.expect(text("⍥").in(row("#2"))).toBeVisible
      yield* scene
        .expect(role("link", { name: "#2 - Hosting renewal" }))
        .toHaveAttribute("data-status", "pending")
      yield* scene.advance("299 millis")
      yield* scene.expect(spinner).toBeAbsent
      yield* scene.settle
      yield* scene
        .expect(role("textbox", { name: "Title" }))
        .toHaveValue("Hosting renewal")
      yield* scene.expect(text("⍥")).toBeAbsent
      // 2 s: the spinner shows after 1 s, then the page.
      yield* scene.click(role("button", { name: "Slow 3G" }))
      yield* scene.expect(text("Loader delay: 2000ms")).toBeVisible
      yield* scene.click(role("link", { name: "#3 - Logo pack" }), {
        until: "pending",
      })
      yield* scene.advance("999 millis")
      yield* scene.expect(spinner).toBeAbsent
      yield* scene.advance("1 millis")
      yield* scene.expect(spinner).toBeVisible
      yield* scene.settle
      yield* scene
        .expect(role("textbox", { name: "Title" }))
        .toHaveValue("Logo pack")
    }).pipe(Effect.scoped),
)

it.effect(
  "hovering a link preloads its route, so the click loads nothing",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/dashboard")
      const loads = () =>
        scene
          .entries()
          .filter(
            (entry) =>
              entry.kind === "loader" &&
              String(JSON.stringify(entry.detail)).includes("users"),
          ).length
      expect(loads()).toBe(0)
      yield* scene.hover(
        role("link", { name: "Users" }).in(
          role("navigation", { name: "Dashboard" }),
        ),
      )
      yield* scene.advance("1 second")
      expect(loads()).toBe(1)
      yield* scene.click(
        role("link", { name: "Users" }).in(
          role("navigation", { name: "Dashboard" }),
        ),
      )
      yield* scene.expect(role("list", { name: "Users" })).toBeVisible
      expect(loads()).toBe(1)
    }).pipe(Effect.scoped),
)

it.effect(
  "Back restores the window's and the item box's scroll; opening the notes keeps it",
  () =>
    Effect.gen(function* () {
      const scene = yield* app("/long")
      const box = document.querySelector<HTMLElement>(
        "[data-scroll-restoration-id=long-items]",
      )!
      window.scrollTo(0, 500)
      box.scrollTop = 90
      yield* scene.click(link("Dashboard"))
      yield* scene.expectUrl("/dashboard")
      expect(window.scrollY).toBe(0)
      const router = yield* scene.run(Effect.service(Router))
      yield* scene.run(router.back)
      yield* scene.expectUrl("/long")
      expect(window.scrollY).toBe(500)
      expect(
        document.querySelector<HTMLElement>(
          "[data-scroll-restoration-id=long-items]",
        )!.scrollTop,
      ).toBe(90)
      yield* scene.navigate("/dashboard/invoices/1")
      window.scrollTo(0, 250)
      yield* scene.click(role("link", { name: "Show notes" }))
      yield* scene.expectUrl("/dashboard/invoices/1?showNotes=true")
      expect(window.scrollY).toBe(250)
    }).pipe(Effect.scoped),
)
