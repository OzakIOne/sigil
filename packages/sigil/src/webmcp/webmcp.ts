import { Layer } from "effect"
import { navigateTool } from "./navigate.ts"
import { type ModelContext, none, WebMcp, type WebMcpShape } from "./service.ts"
import { machineTools, makeRegistry } from "./tools.ts"

/** A `WebMcp` that registers tools on `modelContext`: a page's, a polyfill's, a test's fake. */
export const make = (modelContext: ModelContext): WebMcpShape => {
  const registry = makeRegistry(modelContext)
  return {
    machine: (machine, actor, name, options) =>
      machineTools(registry, machine, actor, name, options),
    router: (routes, router) => navigateTool(registry, routes, router),
  }
}

/**
 * Provides a `WebMcp` that registers tools on the page's
 * `document.modelContext`; where there is none, the default that registers
 * nothing. Provide it to the Layers that render and that make the router.
 */
export const layer: Layer.Layer<never> = Layer.sync(WebMcp, () => {
  const modelContext = (
    globalThis as {
      readonly document?: { readonly modelContext?: ModelContext }
    }
  ).document?.modelContext
  return modelContext === undefined ? none : make(modelContext)
})
