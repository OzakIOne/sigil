import type { Plugin } from "vite"
import type { CssFn } from "yumcss/css"
import { yumcssExtractVite } from "yumcss/vite"
import type { Css, Preset } from "./index.ts"

/**
 * The build step of a css instance: every static `css.class({ … })` imported
 * from a module named `css` or `design` (`./design.ts`, `@acme/design`)
 * becomes a class string literal, and the atomic rules are served as one
 * stylesheet (`yumcss:css`), added to the page without an import.
 * `sigil({ style: css })` from `@sigil/vite` adds it.
 */
export const stylePlugin = <P extends Preset>(css: Css<P>): Plugin =>
  // `createCss` returns yumcss's own function, which carries the preset the extractor reads.
  yumcssExtractVite(css as unknown as CssFn<never>)
