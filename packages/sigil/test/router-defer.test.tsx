import { it } from "@effect/vitest"
import { Effect, Fiber, Schema } from "effect"
import { TestClock } from "effect/testing"
import { AsyncResult, Reactivity } from "effect/reactivity"
import { expect } from "vitest"
import { h } from "sigil/dom"
import { Route, Router, RouterView } from "sigil/router"
import { renderPage, stateScript } from "sigil/server"
import { Scene, text } from "sigil/test"

const calls = { loader: 0, comments: 0, interrupted: 0 }

const root = Route.root()
const homeRoute = Route.make(root, { path: "/" })
const postRoute = Route.make(root, {
  path: "posts/:id",
  params: { id: Schema.FiniteFromString },
  loader: ({ params }) =>
    Effect.sync(() => {
      calls.loader++
      return {
        title: `Post ${params.id}`,
        // Slow: the page does not wait for it.
        comments: Route.defer(
          Effect.sync(() => calls.comments++).pipe(
            Effect.andThen(Effect.sleep(100)),
            Effect.as<ReadonlyArray<string>>(["nice", "agreed"]),
            Effect.onInterrupt(() => Effect.sync(() => calls.interrupted++)),
          ),
        ),
      }
    }),
  schema: Schema.Struct({
    title: Schema.String,
    comments: Schema.Array(Schema.String),
  }),
})

const pages = [
  Route.page(homeRoute, () => h.p("home")),
  Route.page(postRoute, (match) =>
    h.article(
      h.h1(() => match.data().title),
      h.p(() => {
        const comments = match.data().comments()
        return AsyncResult.isSuccess(comments)
          ? `comments: ${comments.value.join(", ")}`
          : "comments: loading"
      }),
    ),
  ),
]

const reset = () => {
  calls.loader = 0
  calls.comments = 0
  calls.interrupted = 0
}

it.effect(
  "a deferred field does not hold the page; it shows when it loads, and leaving interrupts it",
  () =>
    Effect.gen(function* () {
      reset()
      const scene = yield* Scene.make(RouterView(), {
        url: "/posts/1",
        layers: [Router.layer({ root, pages })],
      })
      yield* scene.expect(text("Post 1")).toBeVisible
      yield* scene.expect(text(/^comments/)).toHaveText("comments: loading")
      yield* scene.advance(100)
      yield* scene
        .expect(text(/^comments/))
        .toHaveText("comments: nice, agreed")
      expect(calls).toEqual({ loader: 1, comments: 1, interrupted: 0 })

      // Leaving while it loads interrupts it; coming back loads it again.
      yield* scene.navigate("/posts/2")
      yield* scene.expect(text(/^comments/)).toHaveText("comments: loading")
      yield* scene.navigate("/")
      expect(calls.interrupted).toBe(1)
      yield* scene.navigate("/posts/2")
      yield* scene.expect(text(/^comments/)).toHaveText("comments: loading")
      yield* scene.advance(100)
      yield* scene
        .expect(text(/^comments/))
        .toHaveText("comments: nice, agreed")
    }).pipe(Effect.scoped),
)

it.effect(
  "renderPage waits for deferred fields and sends them; the browser shows them without loading",
  () =>
    Effect.gen(function* () {
      reset()
      const rendering = yield* Effect.forkChild(
        renderPage("/posts/3", { root, pages }),
      )
      // The deferred load sleeps 100 ms: move the clock until the render is done.
      const ticking = yield* Effect.forkChild(
        Effect.forever(Effect.andThen(Effect.yieldNow, TestClock.adjust(10))),
      )
      const page = yield* Fiber.join(rendering)
      yield* Fiber.interrupt(ticking)
      expect(page.html).toContain("comments: nice, agreed")
      expect(page.state.matches).toEqual([
        {
          id: expect.stringContaining("posts/:id"),
          data: { title: "Post 3", comments: ["nice", "agreed"] },
          deferred: ["comments"],
        },
      ])
      reset()
      // The page the server sent carries its state: the router starts from it.
      const holder = document.createElement("div")
      holder.innerHTML = stateScript(page.state)
      document.head.append(holder.firstElementChild!)
      const scene = yield* Scene.make(RouterView(), {
        url: "/posts/3",
        layers: [Router.layer({ root, pages })],
      })
      yield* scene
        .expect(text(/^comments/))
        .toHaveText("comments: nice, agreed")
      expect(calls.loader).toBe(0)
    }).pipe(Effect.scoped, Effect.provide(Reactivity.layer)),
)
