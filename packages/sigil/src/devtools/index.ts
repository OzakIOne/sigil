import { type DevtoolsOptions, layer } from "./devtools.ts"

export { DevtoolsToolkit, PageEntry, PageSummary } from "./devtools.ts"
export type { DevtoolsOptions }

/**
 * The devtools server, for the Node side of an app: `Devtools.layer({ path })`
 * adds `POST`/`GET ${path}/log` and an MCP server at `${path}/mcp` to the
 * app's `HttpRouter`.
 */
export const Devtools = { layer }
