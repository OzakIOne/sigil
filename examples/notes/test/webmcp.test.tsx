import { it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { Port } from "sigil/port"
import { Router, RouterView } from "sigil/router"
import { role, Scene } from "sigil/test"
import {
  type ModelContext,
  type ModelContextTool,
  type ToolResult,
  WebMcp,
} from "sigil/webmcp"
import { chat } from "../src/Chat.ts"
import { backend } from "../src/backend.ts"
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
const agentTools = Layer.succeed(WebMcp, WebMcp.make(modelContext))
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

it.effect(
  "an agent navigates to the notes and adds one through the tools the app registers",
  () =>
    Effect.gen(function* () {
      const scene = yield* Scene.make(RouterView(), {
        layers: [
          agentTools,
          Session.layer,
          Port.app(chat).layer,
          backend.pipe(Layer.provide(HttpRouter.layer)),
          Router.layer({ root: rootRoute, pages }),
        ],
      })
      // The Session service's actor (Actor.make, outside any component) is a tool like a page's machine.
      expect([...tools.keys()].sort()).toEqual([
        "navigate",
        "session.SignIn",
        "session.SignOut",
        "session.state",
      ])
      const signedIn = yield* scene.run(call("session.SignIn", { user: "ada" }))
      expect(signedIn.structuredContent).toEqual({
        state: { _tag: "SignedIn", user: "ada" },
      })

      const opened = yield* scene.run(call("navigate", { route: "/notes" }))
      expect(opened.structuredContent?.["href"]).toBe("/notes")
      expect(tools.get("add-note.run")!.description).toBe(
        "Adds a note with this title; the list shows it once saved.",
      )
      const notes = role("listitem").in(role("complementary"))
      yield* scene
        .expect(notes)
        .toHaveTexts(["Signals", "Statecharts", "Routing"])

      const added = yield* scene.run(
        call("add-note.run", { title: "From an agent" }),
      )
      expect(added.structuredContent).toEqual({
        state: {
          _tag: "Done",
          value: null,
          result: { id: 4, title: "From an agent", body: "" },
        },
      })
      yield* scene
        .expect(notes)
        .toHaveTexts(["Signals", "Statecharts", "Routing", "From an agent"])

      yield* scene.run(call("navigate", { route: "/settings" }))
      expect(tools.has("account.Delete")).toBe(true)
      expect(tools.has("add-note.run")).toBe(false)
      expect([...tools.keys()]).toContain("dialog.Open")
      expect([...tools.keys()]).toContain("tabs.Select")
    }).pipe(Effect.scoped),
)
