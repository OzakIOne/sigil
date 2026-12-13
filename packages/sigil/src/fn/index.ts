/**
 * Server functions: `ServerFn.make(name, { payload, success, error })`
 * defines one (`payload` is the fields of a struct, which the form's fields
 * decode with too); `ServerFn.layerClient` runs calls from the browser.
 */
export * as ServerFn from "./api.ts"
export { ServerFnError, ServerFns } from "./fn.ts"
