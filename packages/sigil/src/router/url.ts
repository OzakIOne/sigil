import { SigilError, SIGIL_MISSING_PARAM } from "../diagnostics/codes.ts"
import type { AnyRoute } from "./route.ts"

/**
 * How the router prints and reads URLs. Internal: apps print a URL with
 * `route.href(...)` and read one with `router.parse(href)`.
 */

/** What marks a `Route.defer` field of loader data. */
export const DeferTypeId = "~sigil/router/Defer"

/** Whether a field of loader data is `Route.defer(effect)`. */
export const isDefer = (u: unknown): u is { readonly effect: unknown } =>
  typeof u === "object" && u !== null && DeferTypeId in u

/**
 * URL search values are JSON when they parse as JSON, strings otherwise, so
 * `?page=2` is the number 2 and `?q=abc` the string "abc" (TanStack's default).
 */
export const parseSearchValue = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export const stringifySearchValue = (value: unknown): string => {
  if (typeof value === "string") {
    return parseSearchValue(value) === value ? value : JSON.stringify(value)
  }
  return JSON.stringify(value)
}

/** The raw (JSON-parsed, not yet decoded) values of a `?search` string. */
export const rawSearch = (search: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, value] of new URLSearchParams(search))
    out[key] = parseSearchValue(value)
  return out
}

export interface HrefOptions {
  readonly params?: Record<string, unknown> | undefined
  readonly search?: Record<string, unknown> | undefined
  readonly hash?: string | undefined
}

/** Fills `:param` and `*` segments with the params encoded by their Schemas, and appends the encoded search. */
export const printHref = (
  route: AnyRoute,
  options: HrefOptions = {},
): string => {
  const params = route.encodeParams(options.params ?? {})
  const defaults = route.encodeParams({})
  const pathname =
    route.fullPath.replace(
      /\/:([A-Za-z0-9_]+)\?$|:([A-Za-z0-9_]+)|\*/g,
      (match, optional: string | undefined, required: string | undefined) => {
        if (optional !== undefined) {
          // An optional last segment is left out when it is missing or its default.
          const value = params[optional]
          return value === undefined ||
            JSON.stringify(value) === JSON.stringify(defaults[optional])
            ? ""
            : `/${encodeURIComponent(String(value))}`
        }
        const name = required
        const value = name === undefined ? params["*"] : params[name]
        if (value === undefined)
          throw new SigilError(
            SIGIL_MISSING_PARAM,
            `${match} of ${route.fullPath}`,
          )
        return name === undefined
          ? String(value)
          : encodeURIComponent(String(value))
      },
    ) || "/"
  const encoded = route.encodeSearch(options.search ?? {})
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(encoded))
    query.set(key, stringifySearchValue(value))
  const search = query.toString()
  return `${pathname}${search === "" ? "" : `?${search}`}${options.hash === undefined ? "" : `#${options.hash}`}`
}
