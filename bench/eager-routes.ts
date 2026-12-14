import type { Plugin } from "vite"

/**
 * The notes app with every page imported up front: rewrites
 * `Route.lazy(() => import("./pages/X.tsx"))` in `routes.tsx` into a static
 * import. bench/chunks.ts and examples/notes/test/route-chunks.test.ts
 * compare the app as written against this.
 */
export const eagerRoutes = (): Plugin => ({
  name: "bench-eager-routes",
  enforce: "pre",
  transform: (code, id) => {
    if (!id.endsWith("/routes.tsx")) return undefined
    const imports: Array<string> = []
    const out = code.replace(
      /Route\.lazy\(\(\) => import\("(\.\/pages\/[^"]+)"\)\)/g,
      (_, path: string) => {
        const name = `Eager${imports.length}`
        imports.push(`import * as ${name} from "${path}"`)
        return `Route.lazy(() => Promise.resolve(${name}))`
      },
    )
    return { code: `${imports.join("\n")}\n${out}`, map: null }
  },
})
