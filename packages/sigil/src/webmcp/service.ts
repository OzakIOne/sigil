import { Context, Effect, type Scope } from "effect"
import type { Tagged } from "../machine/machine.ts"
import type { Location } from "../router/history.ts"
import type { AnyRoute } from "../router/route.ts"

/**
 * WebMCP: a page registers tools that in-browser agents call
 * (`document.modelContext.registerTool`, the W3C Web Machine Learning CG
 * draft, https://webmachinelearning.github.io/webmcp/). `useMachine` and the
 * router hand their machines and routes to the `WebMcp` service; the default
 * registers nothing, so an app without `WebMcp.layer` carries none of the
 * code that makes tools.
 */

/** A tool's result, in MCP's shape: text for the model, and the data. */
export interface ToolResult {
  readonly content: ReadonlyArray<{
    readonly type: "text"
    readonly text: string
  }>
  readonly structuredContent?: { readonly [key: string]: unknown }
  readonly isError?: boolean
}

/** What `registerTool` takes (the draft's `ModelContextTool`). */
export interface ModelContextTool {
  readonly name: string
  readonly description: string
  readonly inputSchema?: object
  readonly annotations?: { readonly readOnlyHint?: boolean }
  readonly execute: (
    input: { readonly [key: string]: unknown },
    options?: { readonly signal?: AbortSignal },
  ) => Promise<ToolResult>
}

/** The part of the draft's `ModelContext` sigil uses. */
export interface ModelContext {
  readonly registerTool: (
    tool: ModelContextTool,
    options?: { readonly signal?: AbortSignal },
  ) => Promise<unknown>
}

/** How a machine's tools are described to agents, given to `useMachine` as `tools`. */
export interface ToolsOptions<Tag extends string = string> {
  /** What the machine is for; starts every description of its tools. */
  readonly description?: string
  /** Per event: its tool's description, or `false` to keep it from agents. */
  readonly events?: { readonly [K in Tag]?: string | false }
  /** The `run` tool's description, or `false` to keep it from agents. */
  readonly run?: string | false
}

/** A running machine as its tools read it: its state, and the send of its handle. */
export interface MachineClient {
  readonly getSnapshot: () => Tagged
  readonly send: (event: Tagged) => void
  readonly subscribe: (listener: (state: Tagged) => void) => () => void
}

/** A machine `useMachine` started: what its tools read and send to. */
export interface MachineLike {
  readonly stateSchema: unknown
  readonly eventSchema: { readonly variants: object }
}

/** What the `navigate` tool reads of the router. */
export interface RouterLike {
  readonly navigate: (
    href: string,
    options?: { readonly replace?: boolean },
  ) => Effect.Effect<void>
  readonly settled: Effect.Effect<void>
  readonly location: () => Location
  readonly matches: () => ReadonlyArray<{
    readonly route: AnyRoute
    readonly status: () => string
  }>
}

export interface WebMcpShape {
  /** Registers the tools of a mounted machine until the Scope closes. */
  readonly machine: (
    machine: MachineLike,
    client: MachineClient,
    name: string,
    options: ToolsOptions | false | undefined,
  ) => Effect.Effect<void, never, Scope.Scope>
  /** Registers the `navigate` tool for `routes` until the Scope closes. */
  readonly router: (
    routes: ReadonlyArray<AnyRoute>,
    router: RouterLike,
  ) => Effect.Effect<void, never, Scope.Scope>
}

/** The `WebMcp` that registers nothing: the default, and `WebMcp.layer` where the browser has no WebMCP. */
export const none: WebMcpShape = {
  machine: () => Effect.void,
  router: () => Effect.void,
}

/** The current WebMCP service; by default `none`. */
export const WebMcp = Context.Reference<WebMcpShape>("sigil/webmcp/WebMcp", {
  defaultValue: () => none,
})
