import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { renderPage } from "sigil/server"
import { role, Scene, text } from "sigil/test"
import { pages } from "../src/app.tsx"
import { mount, routerLayer } from "../src/client.ts"
import { fixtureLayer } from "../src/fixtures.ts"
import { itemUrl } from "../src/Hn.ts"
import { rootRoute } from "../src/routes.tsx"
import { renderDocument } from "../src/server.ts"

/** The server's services, on the fixture API. */
const server = (requests: Array<string> = []) =>
  Layer.mergeAll(fixtureLayer(requests), Reactivity.layer)

/**
 * The server render at `href`. Nothing moves the `TestClock` outside a
 * scene, so it runs on the real clock (the fixtures answer in 200 ms).
 */
const serve = (href: string) =>
  TestClock.withLive(renderPage(href, { root: rootRoute, pages })).pipe(
    Effect.provide(server()),
  )

it.effect(
  "the server renders the thread, its title, and the data to hand over",
  () =>
    Effect.gen(function* () {
      const page = yield* serve("/stories/101")
      expect(page.status).toBe(200)
      expect(page.title).toBe("Sigil ships a Hacker News clone | Hacker News")
      expect(page.html).toContain("Fine-grained updates <i>and</i> machines.")
      expect(page.html).toContain('aria-label="Collapse the replies to carol"')
      // Only routes with a `schema` hand their data over: the story's.
      expect(page.state.matches.map((match) => match.id.split("|")[1])).toEqual(
        ["[101]"],
      )
      const document = yield* TestClock.withLive(
        renderDocument(
          "/stories/101",
          "<title><!--title-->x</title><div id=app><!--app--></div><!--state-->",
        ),
      ).pipe(Effect.provide(server()))
      expect(document.html).toMatch(
        /^<title>Sigil ships a Hacker News clone \| Hacker News<\/title><div id=app>.*<\/div><script type="application\/json" id="sigil-state">/s,
      )
    }),
)

it.effect("the server answers 404 for an unknown user and URL", () =>
  Effect.gen(function* () {
    const user = yield* serve("/users/nobody")
    expect(user.status).toBe(404)
    expect(user.html).toContain("User not found.")
    const nowhere = yield* serve("/a/b/c")
    expect(nowhere.status).toBe(404)
  }),
)

it.effect(
  "the browser adopts the server's page without loading it, then navigates as a SPA",
  () =>
    Effect.gen(function* () {
      const page = yield* serve("/stories/101")
      const container = document.createElement("div")
      container.innerHTML = page.html
      document.body.append(container)
      yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
      const heading = container.querySelector("h1")!

      // The browser: what main.tsx runs, with the fixture API.
      const requests: Array<string> = []
      const scene = yield* Scene.make(mount(container, page.state), {
        url: "/stories/101",
        layers: [fixtureLayer(requests), routerLayer(page.state)],
      })
      expect(container.querySelector("h1")).toBe(heading)
      expect(requests).toEqual([])
      expect(
        scene.entries().filter((entry) => entry.kind === "diagnostic"),
      ).toEqual([])

      // Its handlers are attached: the replies collapse.
      yield* scene.click(
        role("button", { name: "Collapse the replies to carol" }),
      )
      yield* scene.expect(text("About 50 kB & no VDOM.")).toBeHidden

      // A link loads the next page in the browser.
      yield* scene.click(role("link", { name: "HN" }))
      yield* scene.expectUrl("/")
      yield* scene.expect(role("link", { name: "more >" })).toBeVisible
      expect(requests).toEqual(["https://node-hnapi.herokuapp.com/news?page=1"])
      expect(requests).not.toContain(itemUrl(101))
    }).pipe(Effect.scoped),
)
