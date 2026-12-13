import { WebMcp as Tag } from "./service.ts"
import { layer, make } from "./webmcp.ts"

export type {
  ModelContext,
  ModelContextTool,
  ToolResult,
  ToolsOptions,
  WebMcpShape,
} from "./service.ts"

/**
 * WebMCP tools for every action: `WebMcp.layer` at the app's root registers
 * each mounted machine's events, `run` and state, and the router's
 * `navigate`, on `document.modelContext`. `WebMcp.make(modelContext)` is the
 * registry over a given model context (a test's fake, a polyfill).
 */
export const WebMcp = Object.assign(Tag, { layer, make })
