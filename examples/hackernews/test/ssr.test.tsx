import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { expect } from "vitest"
import { start } from "sigil/dom"
import { Router } from "sigil/router"
import { stateScript } from "sigil/server"
import { role, Scene, text } from "sigil/test"
import { pages } from "../src/app.tsx"
import { fixtureLayer } from "../src/fixtures.ts"
import { itemUrl } from "../src/Hn.ts"
import { rootRoute } from "../src/routes.tsx"

const app = { root: rootRoute, pages }

/** The server render at `href`, on the fixture API, under the test's clock. */
const serve = (href: string) =>
  Scene.renderPage(href, app, { layers: [fixtureLayer()] })

it.effect(
  "the server renders the thread, its comments' HTML as is, its title, and the data to hand over",
  () =>
    Effect.gen(function* () {
      const page = yield* serve("/stories/101")
      expect(page.status).toBe(200)
      expect(page.head.title).toBe(
        "Sigil ships a Hacker News clone | Hacker News",
      )
      // HN's HTML, printed unescaped (`innerHTML`).
      expect(page.html).toContain("Fine-grained updates <i>and</i> machines.")
      expect(page.html).toContain('aria-label="Collapse the replies to carol"')
      // Only routes with a `schema` hand their data over: the story's.
      expect(page.state.matches.map((match) => match.id.split("|")[1])).toEqual(
        ["[101]"],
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
      // The body the server sends (`renderDocument`): the page, then its state.
      document.body.innerHTML = `<div id="app">${page.html}</div>${stateScript(page.state)}`
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          document.body.innerHTML = ""
        }),
      )
      const container = document.getElementById("app")!
      const heading = container.querySelector("h1")!
      const comment = container.querySelector("i")!

      // The browser: what main.tsx runs, with the fixture API.
      const requests: Array<string> = []
      const scene = yield* Scene.make(Layer.effectDiscard(start(container)), {
        url: "/stories/101",
        layers: [fixtureLayer(requests), Router.layer(app)],
      })
      expect(container.querySelector("h1")).toBe(heading)
      // The comment's HTML is the server's nodes, adopted as drawn.
      expect(container.querySelector("i")).toBe(comment)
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
