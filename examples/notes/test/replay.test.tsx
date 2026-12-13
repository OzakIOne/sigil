import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { Replay, Session as Recorded } from "sigil/replay"
import { Port } from "sigil/port"
import { Router, RouterView } from "sigil/router"
import { role, Scene } from "sigil/test"
import { chat } from "../src/Chat.ts"
import { backend } from "../src/backend.ts"
import { pages, rootRoute } from "../src/routes.tsx"
import { Session } from "../src/Session.ts"

/** The notes app as main.tsx wires it, with its time travel, in memory at `url`. */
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

/**
 * The app's header and page as text, with each element's attributes sorted
 * (the order they were set in differs), without what differs between two
 * apps by construction: element ids count actors per process.
 */
const html = (root: HTMLElement) => {
  const show = (node: Node): string => {
    if (!(node instanceof Element)) return node.textContent ?? ""
    const attributes = [...node.attributes]
      .map(
        (a) =>
          ` ${a.name}="${a.value.replaceAll(/(dialog|tabs)-\d+:/g, "$1:")}"`,
      )
      .sort()
      .join("")
    const children = [...node.childNodes].map(show).join("")
    return `<${node.localName}${attributes}>${children}</${node.localName}>`
  }
  return show(root.querySelector("header")!) + show(root.querySelector("main")!)
}

const JsonSession = Schema.fromJsonString(Recorded)
const back = Replay.use((replay) => replay.back)

it.effect(
  "clicks recorded in the notes app replay into a fresh app with the same DOM",
  () =>
    Effect.gen(function* () {
      // The first app: type a name, open the settings, delete the account through the dialog.
      const first = yield* Effect.gen(function* () {
        const scene = yield* notesApp("/login")
        yield* scene.type(role("textbox"), "grace")
        yield* scene.click(role("link", { name: "Settings" }))
        yield* scene.click(role("tab", { name: "Danger zone" }))
        yield* scene.click(role("button", { name: "Delete account…" }))
        yield* scene.expect(role("dialog")).toBeVisible
        const shownOpen = html(scene.root)
        yield* scene.click(role("button", { name: "Delete" }))
        yield* scene.expect(role("button", { name: "Deleted" })).toBeVisible
        return {
          html: html(scene.root),
          shownOpen,
          json: yield* scene.run(
            Replay.use((replay) =>
              Schema.encodeEffect(JsonSession)(replay.session()),
            ),
          ),
        }
      }).pipe(Effect.scoped)

      // A fresh app, elsewhere: the exported session puts it where the first one ended.
      const scene = yield* notesApp("/")
      yield* scene.expect(role("heading")).toHaveText("Home")
      const recorded = yield* Schema.decodeEffect(JsonSession)(first.json)
      yield* scene.run(Replay.use((replay) => replay.load(recorded)))
      yield* scene.expectUrl("/settings")
      expect(html(scene.root)).toBe(first.html)

      // Two steps back: the Delete click's two transitions (account, dialog) undone, the dialog open again.
      yield* scene.run(back)
      yield* scene.run(back)
      expect(html(scene.root)).toBe(first.shownOpen)

      // The name typed (its last key), on the sign-in page.
      const typed = recorded.entries.findLast(
        (entry) => entry.kind === "transition" && entry.name === "login",
      )!
      expect(typed.detail).toMatchObject({
        event: "Typed",
        fields: { name: "grace" },
        state: { _tag: "Idle", value: "grace" },
      })
      yield* scene.run(Replay.use((replay) => replay.goTo(typed.seq)))
      yield* scene.expectUrl("/login")
      yield* scene.expect(role("textbox")).toHaveValue("grace")

      // Live again: the fresh app is where it was, and its own.
      yield* scene.run(Replay.use((replay) => replay.resume))
      yield* scene.expectUrl("/")
      yield* scene.expect(role("heading")).toHaveText("Home")
    }).pipe(Effect.scoped),
)
