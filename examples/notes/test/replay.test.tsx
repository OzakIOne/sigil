import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { EventLog } from "sigil/log"
import { Replay, Session as Recorded } from "sigil/replay"
import { History, Router, RouterView } from "sigil/router"
import { Notes } from "../src/Notes.ts"
import { pages, rootRoute } from "../src/routes.tsx"
import { Session } from "../src/Session.ts"

/** The notes app as main.tsx wires it, in memory at `url`. */
const app = (url: string) =>
  Layer.mergeAll(Notes.layer, Session.layer, History.layerMemory(url)).pipe(
    Layer.provideMerge(Layer.fresh(Replay.layer)),
    Layer.provideMerge(EventLog.layer()),
    Layer.provideMerge(Reactivity.layer),
  )

const mountApp = Effect.gen(function* () {
  const container = document.createElement("div")
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  const router = yield* Router.make({ root: rootRoute, pages })
  yield* render(RouterView(), container).pipe(
    Effect.provideService(Router, router),
  )
  yield* router.settled
  return { container, router }
})

const until = (f: () => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 200 && !f(); i++) yield* Effect.sleep(10)
    expect(f()).toBe(true)
  })

const button = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.startsWith(text),
  )!

const link = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll("a")].find((a) => a.textContent === text)!

/**
 * The app's header and page as text, with each element's attributes sorted
 * (the order they were set in differs), without what differs between two
 * apps by construction: element ids count actors per process, and the time
 * travel bar says whether it is live.
 */
const html = (container: HTMLElement) => {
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
  return (
    show(container.querySelector("header")!) +
    show(container.querySelector("main")!)
  )
}

const JsonSession = Schema.fromJsonString(Recorded)

it.live(
  "clicks recorded in the notes app replay into a fresh app with the same DOM",
  () =>
    Effect.gen(function* () {
      // The first app: type a name, open the settings, delete the account through the dialog.
      const first = yield* Effect.gen(function* () {
        const { container } = yield* mountApp
        const input = container.querySelector<HTMLInputElement>("main input")!
        input.value = "grace"
        input.dispatchEvent(new Event("input"))
        link(container, "Settings").click()
        yield* until(
          () => container.querySelector("h1")?.textContent === "Settings",
        )
        button(container, "Danger zone").click()
        button(container, "Delete account").click()
        expect(container.querySelector('[role="dialog"]')).not.toBeNull()
        const shownOpen = html(container)
        ;[...container.querySelectorAll("button")]
          .find((b) => b.textContent === "Delete")!
          .click()
        yield* until(() => button(container, "Deleted") !== undefined)
        return {
          html: html(container),
          shownOpen,
          json: yield* Schema.encodeEffect(JsonSession)(
            (yield* Replay).session(),
          ),
        }
      }).pipe(Effect.scoped, Effect.provide(app("/login")))

      // A fresh app, elsewhere: the exported session puts it where the first one ended.
      const { container, router } = yield* mountApp
      expect(container.querySelector("h1")?.textContent).toBe("Home")
      const replay = yield* Replay
      const recorded = yield* Schema.decodeEffect(JsonSession)(first.json)
      yield* replay.load(recorded)
      expect(router.location().pathname).toBe("/settings")
      expect(html(container)).toBe(first.html)

      // One step back: the Delete click's transitions undone, the dialog open again.
      while (button(container, "Deleted") !== undefined) yield* replay.back
      expect(html(container)).toBe(first.shownOpen)

      // The typed name, on the sign-in page.
      const log = recorded.entries
      const typed = log.find(
        (entry) => entry.kind === "transition" && entry.name === "login",
      )!
      expect(typed.detail).toMatchObject({
        event: "Typed",
        fields: { name: "grace" },
        state: { _tag: "Idle", value: "grace" },
      })
      yield* replay.goTo(typed.seq)
      expect(router.location().pathname).toBe("/login")
      expect(
        container.querySelector<HTMLInputElement>("main input")!.value,
      ).toBe("grace")

      // Live again: the fresh app is where it was, and its own.
      yield* replay.resume
      expect(router.location().pathname).toBe("/")
      expect(container.querySelector("h1")?.textContent).toBe("Home")
    }).pipe(Effect.scoped, Effect.provide(app("/"))),
)
