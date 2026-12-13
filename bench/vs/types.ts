/**
 * Type safety probes for sigil, effect/ui and TanStack Router + React (Solid's
 * are in types.solid.tsx, which needs Solid's JSX). Every line a compiler catches
 * carries `@ts-expect-error`; a line without it compiles, so that framework
 * does not catch the mistake. `tsc --noEmit` passing is the proof, both ways:
 * a mistake caught without the comment fails, and an unused comment fails.
 * Nothing here runs.
 */
import {
  createRootRouteWithContext,
  createRouter,
  linkOptions,
} from "@tanstack/react-router"
import { Context, Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { createContext, createElement, useContext } from "react"
import { h, render, renderUnsafe } from "sigil/dom"
import { component } from "sigil/render"
import { Link, Route } from "sigil/router"
import { AppRoute } from "./router.effectui.ts"
import { homeRoute, itemRoute } from "./router.sigil.ts"

declare const eh: Html.H<"Clicked">
declare const el: HTMLElement

export const probes = () => {
  // 1. A `div` inside a `ul`.
  // @ts-expect-error sigil: `ul` only accepts `li`
  h.ul(h.div("x"))
  eh.ul(eh.div("x")) // effect/ui: compiles
  eh.ul.children(eh.div("x")) // effect/ui: compiles
  createElement("ul", null, createElement("div", null, "x")) // React: compiles

  // 2. Text inside an `input`.
  // @ts-expect-error sigil: `input` has no children
  h.input("x")
  // @ts-expect-error effect/ui: a void element is not callable
  eh.input("x")
  // @ts-expect-error effect/ui: a void element has no `children`
  eh.input.children("x")
  createElement("input", null, "x") // React: compiles, throws when rendered

  // 3. A wrong event payload.
  // @ts-expect-error sigil: a click is a PointerEvent, it has no `key`
  h.button({ onClick: (event) => event.key })
  // @ts-expect-error sigil: `currentTarget` is the HTMLInputElement
  h.input({ onInput: (event) => event.currentTarget.checked.toFixed() })
  // @ts-expect-error effect/ui: a click's payload has no `value`
  eh.button.on("click", ({ value }) => (value === "" ? "Clicked" : undefined))
  // @ts-expect-error effect/ui: an input's payload has no `key`
  eh.input.on("input", ({ key }) => (key === "" ? "Clicked" : undefined))
  // @ts-expect-error effect/ui: "Other" is not one of this component's messages
  eh.button.on("click", "Other")

  // 4. An attribute the element does not have.
  // @ts-expect-error sigil: `button` has no `href`
  h.button({ href: "/x" })
  // @ts-expect-error effect/ui: `button` has no `href` shorthand
  eh.button.href("/x")
  eh.button.attr("href", "/x") // effect/ui: `attr` is the untyped escape hatch
}

// 5. A service the app never provides.
class Notes extends Context.Service<Notes, { readonly count: number }>()(
  "Notes",
) {}
const NotesCount = component(() =>
  Notes.use((notes) => Effect.succeed(h.p(String(notes.count)))),
)
export const mountSigil = () => {
  // @ts-expect-error sigil: `renderUnsafe` cannot provide `Notes`
  renderUnsafe(NotesCount(), el)
  // @ts-expect-error sigil: `render` requires `Notes`
  Effect.runFork(Effect.scoped(render(NotesCount(), el)))
}

class LoadCount extends Command.Service<LoadCount>()("LoadCount", {
  args: {},
  success: Schema.Number,
}) {}
const CountMessage = UiSchema.TaggedEnum({
  Clicked: {},
  Loaded: { count: Schema.Number },
})
const Count = Html.component({
  name: "Count",
  model: Schema.Struct({ count: Schema.Number }),
  message: CountMessage,
}).make({
  init: () => ({ count: 0 }),
  update: {
    Clicked: ($) =>
      $.run(
        LoadCount.make({}).pipe(
          Command.map((count) => CountMessage.Loaded({ count })),
        ),
      ),
    Loaded: ($, { count }) => $.evolve({ count }),
  },
  view: (h, model) =>
    h.button.on("click", CountMessage.Clicked()).children(String(model.count)),
})
const launched = Layer.launch(BrowserHost.mount(Count, {}, el))
// The Effect language service reports this mistake a second time and does
// not honour @ts-expect-error; the TypeScript error below is the probe.
// @effect-diagnostics missingEffectContext:skip-file
export const mountEffectUi = () =>
  // @ts-expect-error effect/ui: the mount still requires `LoadCount`
  Effect.runFork(launched)

// 6. Routes: the item route of the two-route apps (router.*.ts) is
// `/items/:id` with a number `id` and a string `tab` search param.
export const routeProbes = () => {
  // A missing route param.
  // @ts-expect-error sigil: `params` is required
  Link({ to: itemRoute, children: "x" })
  // @ts-expect-error sigil: `route.href` does require `params`
  itemRoute.href()
  // @ts-expect-error effect/ui: `params` is required
  AppRoute.Item.href()
  // @ts-expect-error TanStack: `params` is required
  linkOptions({ to: "/items/$id" })

  // A param of the wrong type.
  // @ts-expect-error sigil: `id` is a number
  Link({ to: itemRoute, params: { id: "x" }, children: "x" })
  // @ts-expect-error effect/ui: `id` is a number
  AppRoute.Item.href({ params: { id: "x" } })
  // @ts-expect-error TanStack: `id` is a number (from `params.parse`)
  linkOptions({ to: "/items/$id", params: { id: "x" } })

  // A search param of the wrong type.
  // @ts-expect-error sigil: `tab` is a string
  Link({ to: itemRoute, params: { id: 1 }, search: { tab: 1 }, children: "x" })
  // @ts-expect-error effect/ui: `tab` is a string
  AppRoute.Item.href({ params: { id: 1 }, search: { tab: 1 } })
  // @ts-expect-error TanStack: `tab` is a string (from `validateSearch`)
  linkOptions({ to: "/items/$id", params: { id: 1 }, search: { tab: 1 } })

  // Route data read outside its route: a page only receives its own match.
  Route.page(itemRoute, (match) => h.h1(() => match.data().title)) // sigil: `data` is typed
  // @ts-expect-error sigil: the home route has no data with a `title`
  Route.page(homeRoute, (match) => h.h1(() => match.data().title))
  const ItemTitle = (match: Route.MatchHandle<typeof itemRoute>) =>
    h.h1(() => match.data().title)
  // @ts-expect-error sigil: a page of the item route cannot be given the home route's match
  Route.page(homeRoute, ItemTitle)

  // A route that does not exist.
  // @ts-expect-error TanStack: no route `/nope`
  linkOptions({ to: "/nope" })
  // @ts-expect-error effect/ui: no route `Nope`
  AppRoute.Nope.href()
  // sigil: `to` takes a route object, so a missing route is a missing name.
}

// 7. A dependency the app never provides, in React. TanStack's router context
// is typed: a router built without it does not compile. React context has a
// default value, so a missing Provider compiles and reads the default.
const NotesContext = createContext<{ readonly count: number }>({ count: 0 })
export const reactProbes = () => {
  const rootWithContext = createRootRouteWithContext<{
    readonly notes: { readonly count: number }
  }>()()
  // @ts-expect-error TanStack: `context.notes` is required
  createRouter({ routeTree: rootWithContext })
  const Count = () => createElement("p", null, useContext(NotesContext).count)
  return createElement(Count) // React: compiles, renders the default
}
