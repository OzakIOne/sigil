import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { Router, RouterView } from "sigil/router"
import { role, Scene, text } from "sigil/test"
import { pages } from "../src/app.tsx"
import { fixtureLayer } from "../src/fixtures.ts"
import { itemUrl } from "../src/Hn.ts"
import { rootRoute } from "../src/routes.tsx"

/** The app as main.tsx wires it, at `url`, on the fixture API; `requests` collects each URL it fetches. */
const hackerNews = (url: string, requests: Array<string> = []) =>
  Scene.make(RouterView(), {
    url,
    layers: [fixtureLayer(requests), Router.layer({ root: rootRoute, pages })],
  })

const stories = role("listitem").in(role("list"))
const pagesNav = role("navigation", { name: "Pages" })

it.effect("the top feed lists 30 stories and pages through them", () =>
  Effect.gen(function* () {
    const scene = yield* hackerNews("/")
    yield* scene.expect(text("page 1").in(pagesNav)).toBeVisible
    yield* scene
      .expect(role("link", { name: "Sigil ships a Hacker News clone" }))
      .toHaveAttribute("href", "https://example.com/101")
    yield* scene
      .expect(role("listitem", { name: /Sigil ships/ }))
      .toHaveText(
        "99Sigil ships a Hacker News clone (example.com) by alice 3 hours ago | 5 comments",
      )
    // An Ask HN post has no site: its title opens the thread.
    yield* scene
      .expect(role("link", { name: "Ask HN: What are you building?" }))
      .toHaveAttribute("href", "/stories/102")
    yield* scene
      .expect(text("< prev").in(pagesNav))
      .toHaveAttribute("aria-disabled", "true")

    yield* scene.click(role("link", { name: "more >" }))
    yield* scene.expectUrl("/?page=2")
    yield* scene.expect(text("page 2").in(pagesNav)).toBeVisible
    yield* scene
      .expect(stories)
      .toHaveTexts([/Older story 1/, /Older story 2/, /Older story 3/])
    // Three stories: the last page.
    yield* scene
      .expect(text("more >").in(pagesNav))
      .toHaveAttribute("aria-disabled", "true")

    yield* scene.click(role("link", { name: "< prev" }))
    yield* scene.expectUrl("/")
    yield* scene.expect(text("page 1").in(pagesNav)).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect("the nav switches feeds; a job has no author", () =>
  Effect.gen(function* () {
    const scene = yield* hackerNews("/")
    yield* scene.click(role("link", { name: "New" }))
    yield* scene.expectUrl("/new")
    yield* scene
      .expect(stories)
      .toHaveTexts([/^\d+Brand new/, /^\d+Newer still/])
    yield* scene
      .expect(role("link", { name: "New" }))
      .toHaveAttribute("aria-current", "page")

    yield* scene.click(role("link", { name: "Ask" }))
    yield* scene.expectUrl("/ask")
    yield* scene
      .expect(stories)
      .toHaveTexts([
        "98Ask HN: What are you building? by bob 3 hours ago | discuss ask",
      ])

    yield* scene.click(role("link", { name: "Jobs" }))
    yield* scene.expectUrl("/job")
    yield* scene
      .expect(stories)
      .toHaveTexts(["Sigil Labs is hiring (example.com) 3 hours ago job"])
  }).pipe(Effect.scoped),
)

it.effect("a story shows its thread; replies collapse and expand", () =>
  Effect.gen(function* () {
    const scene = yield* hackerNews("/")
    yield* scene.click(role("link", { name: "5 comments" }))
    yield* scene.expectUrl("/stories/101")
    yield* scene
      .expect(role("heading"))
      .toHaveText("Sigil ships a Hacker News clone")
    yield* scene.expect(text("5 comments")).toBeVisible
    yield* scene.expect(text("Fine-grained updates and machines.")).toBeVisible
    yield* scene.expect(text("How big is it?")).toBeVisible
    yield* scene.expect(text("About 50 kB & no VDOM.")).toBeVisible
    yield* scene.expect(text("pnpm dev")).toBeVisible
    yield* scene
      .expect(role("link", { name: "the docs" }))
      .toHaveAttribute("href", "https://example.com/docs")
    yield* scene.expect(text("[deleted] 2 hours ago")).toBeVisible

    yield* scene.click(
      role("button", { name: "Collapse the replies to carol" }),
    )
    yield* scene.expect(text("About 50 kB & no VDOM.")).toBeHidden
    yield* scene.expect(text("pnpm dev")).toBeHidden
    const expand = role("button", { name: "Expand the replies to carol" })
    yield* scene.expect(expand).toHaveText("[+] 2 replies collapsed")
    yield* scene.expect(expand).toHaveAttribute("aria-expanded", "false")

    yield* scene.click(expand)
    yield* scene.expect(text("About 50 kB & no VDOM.")).toBeVisible
    yield* scene.expectLog("transition", {
      detail: { event: "Toggle", to: "Idle" },
    })
  }).pipe(Effect.scoped),
)

it.effect("an Ask HN post shows its text", () =>
  Effect.gen(function* () {
    const scene = yield* hackerNews("/stories/102")
    yield* scene.expect(text("Share what you are working on this week."))
      .toBeVisible
    yield* scene.expect(text("No comments yet.")).toBeVisible
  }).pipe(Effect.scoped),
)

it.effect("a user page, from a story", () =>
  Effect.gen(function* () {
    const scene = yield* hackerNews("/stories/101")
    yield* scene.click(role("link", { name: "alice" }))
    yield* scene.expectUrl("/users/alice")
    yield* scene.expect(role("heading")).toHaveText("User : alice")
    yield* scene.expect(text("Created: 2006-10-09")).toBeVisible
    yield* scene.expect(text("Karma: 4242")).toBeVisible
    yield* scene.expect(text("I write parsers. site")).toBeVisible
    yield* scene
      .expect(role("link", { name: "submissions" }))
      .toHaveAttribute(
        "href",
        "https://news.ycombinator.com/submitted?id=alice",
      )
  }).pipe(Effect.scoped),
)

it.effect(
  "unknown users, stories and URLs are not found, inside the shell",
  () =>
    Effect.gen(function* () {
      const scene = yield* hackerNews("/users/nobody")
      yield* scene.expect(role("heading")).toHaveText("User not found.")
      yield* scene.expect(role("link", { name: "HN" })).toBeVisible
      yield* scene.navigate("/stories/999")
      yield* scene.expect(role("heading")).toHaveText("Story not found.")
      yield* scene.navigate("/best")
      yield* scene.expect(role("heading")).toHaveText("Not found")
      yield* scene.navigate("/stories/not-a-number")
      yield* scene.expect(role("heading")).toHaveText("Not found")
    }).pipe(Effect.scoped),
)

it.effect(
  "a feed that fails shows the error page, and its retry loads it",
  () =>
    Effect.gen(function* () {
      const scene = yield* hackerNews("/")
      yield* scene.click(role("link", { name: "Show" }))
      yield* scene.expectUrl("/show")
      yield* scene
        .expect(role("alert"))
        .toHaveText(/^Hacker News could not be reached\./)
      yield* scene.click(role("button", { name: "Try again" }))
      yield* scene.expect(stories).toHaveTexts([/Show HN: sigil/])
    }).pipe(Effect.scoped),
)

it.effect("hovering a link loads its page once, before the click", () =>
  Effect.gen(function* () {
    const requests: Array<string> = []
    const scene = yield* hackerNews("/", requests)
    yield* scene.hover(role("link", { name: "5 comments" }))
    yield* scene.advance("300 millis")
    expect(requests.filter((url) => url === itemUrl(101))).toHaveLength(1)
    yield* scene.click(role("link", { name: "5 comments" }))
    yield* scene.expect(text("5 comments")).toBeVisible
    expect(requests.filter((url) => url === itemUrl(101))).toHaveLength(1)
  }).pipe(Effect.scoped),
)

it.effect(
  "a slow page keeps the old one for a second, then shows Loading…",
  () =>
    Effect.gen(function* () {
      const scene = yield* hackerNews("/")
      const bar = scene.root.querySelector('[role="progressbar"]')!
      // `until: "pending"`: the step ends with the navigation midway.
      yield* scene.click(
        role("link", { name: "discuss" }).in(
          role("listitem", { name: /two seconds/ }),
        ),
        { until: "pending" },
      )
      yield* scene.advance("500 millis")
      expect(bar.getAttribute("aria-busy")).toBe("true")
      expect(scene.root.textContent).toContain("page 1")
      yield* scene.advance("600 millis")
      yield* scene.expect(role("status")).toHaveText("Loading…")
      yield* scene.settle
      yield* scene.expect(
        role("heading", { name: "A thread that takes two seconds" }),
      ).toBeVisible
      expect(bar.getAttribute("aria-busy")).toBe("false")
    }).pipe(Effect.scoped),
)
