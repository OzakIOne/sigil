import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { render } from "sigil/dom"
import { History, Router, RouterView } from "sigil/router"
import {
  type ModelContext,
  type ModelContextTool,
  type ToolResult,
  WebMcp,
} from "sigil/webmcp"
import { Notes } from "../src/Notes.ts"
import { pages, rootRoute } from "../src/routes.tsx"
import { Session } from "../src/Session.ts"

/** A page's `document.modelContext`, and what an agent does with it. */
const tools = new Map<string, ModelContextTool>()
const modelContext: ModelContext = {
  registerTool: (tool, options) => {
    if (tools.has(tool.name))
      return Promise.reject(new Error(`Duplicate tool name ${tool.name}`))
    tools.set(tool.name, tool)
    options?.signal?.addEventListener("abort", () => tools.delete(tool.name))
    return Promise.resolve(undefined)
  },
}
const roundTrip = (value: unknown) =>
  Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(
    JSON.stringify(value),
  ).pipe(Effect.orDie)
const call = Effect.fnUntraced(function* (name: string, input: object = {}) {
  const tool = tools.get(name)
  if (tool === undefined) return yield* Effect.die(`no tool ${name}`)
  const sent = (yield* roundTrip(input)) as { readonly [key: string]: unknown }
  return (yield* roundTrip(
    yield* Effect.promise(() => tool.execute(sent)),
  )) as ToolResult
})

const app = Layer.mergeAll(
  Notes.layer,
  Session.layer,
  History.layerMemory("/"),
  Layer.succeed(WebMcp, WebMcp.make(modelContext)),
).pipe(Layer.provideMerge(Reactivity.layer))

const until = (f: () => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 200 && !f(); i++) yield* Effect.sleep(10)
    expect(f()).toBe(true)
  })

it.live(
  "an agent navigates to the notes and adds one through the tools the app registers",
  () =>
    Effect.gen(function* () {
      const container = document.createElement("div")
      const router = yield* Router.make({ root: rootRoute, pages })
      yield* render(RouterView(), container).pipe(
        Effect.provideService(Router, router),
      )
      yield* router.settled
      expect([...tools.keys()]).toEqual(["navigate"])

      const opened = yield* call("navigate", { route: "/notes" })
      expect(opened.structuredContent?.["href"]).toBe("/notes")
      yield* until(() => tools.has("add-note.run"))
      expect(tools.get("add-note.run")!.description).toBe(
        "Adds a note with this title; the list shows it once saved.",
      )
      const items = () =>
        [...container.querySelectorAll("aside li")].map((li) => li.textContent)
      expect(items()).toEqual(["Signals", "Statecharts", "Routing"])

      const added = yield* call("add-note.run", { title: "From an agent" })
      expect(added.structuredContent).toEqual({
        state: {
          _tag: "Done",
          value: null,
          result: { id: 4, title: "From an agent", body: "" },
        },
      })
      yield* until(() => items().includes("From an agent"))

      yield* call("navigate", { route: "/settings" })
      yield* until(() => tools.has("account.Delete"))
      expect(tools.has("add-note.run")).toBe(false)
      expect([...tools.keys()]).toContain("dialog.Open")
      expect([...tools.keys()]).toContain("tabs.Select")
    }).pipe(Effect.scoped, Effect.provide(app)),
)
