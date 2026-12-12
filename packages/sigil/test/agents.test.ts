import { describe, expect, it } from "vitest"
import * as kit from "@sigil/kit"
import * as dom from "sigil/dom"
import * as machine from "sigil/machine"
import * as render from "sigil/render"
import * as router from "sigil/router"
import * as signal from "sigil/signal"
import * as live from "sigil/live"
import * as query from "sigil/query"
import * as server from "sigil/server"
import * as sse from "sigil/sse"
import * as tree from "sigil/tree"

const { readFileSync } = process.getBuiltinModule("node:fs")
const { join } = process.getBuiltinModule("node:path")
const agents = readFileSync(join(import.meta.dirname, "../AGENTS.md"), "utf8")

const namespaces = new Set(["Route", "Router", "History", "Query", "Live"])

/** packages/sigil/AGENTS.md is the API page agents read: every runtime export must be in it. */
describe("AGENTS.md", () => {
  const modules = {
    signal,
    render,
    dom,
    tree,
    router,
    machine,
    sse,
    query,
    live,
    server,
    kit,
  }
  for (const [name, mod] of Object.entries(modules)) {
    it(`names every export of ${name}`, () => {
      const missing = Object.entries(mod).flatMap(([key, value]) => [
        ...(agents.includes(`\`${key}\``) ? [] : [key]),
        ...(namespaces.has(key)
          ? Object.keys(value as object).filter(
              (member) => !agents.includes(`\`${member}\``),
            )
          : []),
      ])
      expect(missing).toEqual([])
    })
  }
})
