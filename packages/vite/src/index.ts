import type { Css, Preset } from "@sigil/style"
import type { CssFn } from "yumcss/css"
import { yumcssExtractVite } from "yumcss/vite"
import { mergeConfig, type Plugin, type UserConfig } from "vite"

const core: Plugin = {
  name: "sigil",
  config: (config) => {
    const jsx: UserConfig =
      config.oxc === false || config.oxc?.jsx !== undefined
        ? {}
        : { oxc: { jsx: { runtime: "automatic", importSource: "@sigil/jsx" } } }
    return mergeConfig(jsx, {
      resolve: { dedupe: ["effect"] },
      build: {
        rolldownOptions: {
          treeshake: {
            moduleSideEffects: [
              { test: /[\\/]effect-machine[\\/]dist[\\/]/, sideEffects: false },
            ],
          },
        },
      },
    })
  },
}

/**
 * The build step of a css instance: every static `css.class({ … })` imported
 * from a module named `css` or `design` (`./design.ts`, `@acme/design`)
 * becomes a class string literal, and the atomic rules are served as one
 * stylesheet (`yumcss:css`), added to the page without an import.
 */
const stylePlugin = <P extends Preset>(css: Css<P>): Plugin =>
  // `createCss` returns yumcss's own function, which carries the preset the extractor reads.
  yumcssExtractVite(css as unknown as CssFn<never>)

/**
 * The Vite setup every sigil app needs, in one place:
 *
 * - one copy of `effect`, or services and schemas from two copies stop matching;
 * - JSX compiled for `@sigil/jsx`, unless the app chose another runtime;
 * - `effect-machine` treated as side-effect free: it is, but its package.json
 *   does not say so, which kept unused modules such as its test harness.
 *
 * - with `style`, the app's css instance (`createCss(preset)` from
 *   `@sigil/style`): every static `css.class({ … })` becomes a class string
 *   and the atomic rules one stylesheet, added to the page without an import.
 *
 * Route code splitting needs nothing here: `Route.lazy(() => import(...))`
 * makes a chunk, and the router fetches it on hover with the route's data.
 */
export const sigil = <P extends Preset>(
  options: { readonly style?: Css<P> } = {},
): Array<Plugin> =>
  options.style === undefined ? [core] : [core, stylePlugin(options.style)]
