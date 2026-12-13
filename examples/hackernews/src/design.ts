import {
  createCss,
  define,
  presetConditions,
  type YumCSSProperties,
} from "@sigil/style"

/**
 * The Hacker News design system: the look of the Vue/Solid HN clones (blue
 * header, white cards on gray). It is its own preset rather than the other
 * examples' `@sigil/design`, which has no line height, white space, word
 * wrapping or fixed header offsets; every value the pages use is a token here.
 */

const tokens = define.tokens({
  colors: {
    $white: "#ffffff",
    "$gray-50": "#f2f3f5",
    "$gray-100": "#eeeeee",
    "$gray-300": "#aaaaaa",
    "$gray-600": "#626262",
    "$slate-700": "#34495e",
    "$blue-700": "#335d92",
    "$cream-50": "#fffbf2",
    "$red-700": "#b3261e",
    "$orange-500": "#ff6600",
    $glass: "rgb(255 255 255 / 0.8)",
  },
  spacing: {
    "3xs": "0.3em",
    "2xs": "0.5em",
    xs: "1em",
    sm: "1.5em",
    md: "1.8em",
    lg: "2em",
    xl: "30px",
    gutter: "80px",
    /** Below the fixed header. */
    header: "55px",
  },
  sizes: {
    none: "0",
    bar: "3px",
    full: "100%",
    page: "800px",
    header: "55px",
    score: "80px",
    label: "4em",
  },
  positions: { header: "55px", zero: "0" },
  borderWidths: { hairline: "1px" },
  radii: { sm: "2px", md: "4px" },
  fonts: {
    body: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Helvetica Neue", sans-serif',
  },
  fontSizes: {
    small: "0.85em",
    comment: "0.9em",
    body: "15px",
    score: "1.1em",
    title: "1.5em",
  },
  fontWeights: { light: "300", regular: "400", bold: "700" },
  lineHeights: { tight: "20px", nav: "24px" },
  shadows: { card: "0 1px 2px rgb(0 0 0 / 0.1)" },
})

const themed = tokens.defineSemanticTokens(
  { base: "" },
  {
    semantic: {
      page: { base: "colors.$gray-50" },
      card: { base: "colors.$white" },
      text: { base: "colors.$slate-700" },
      muted: { base: "colors.$gray-600" },
      faint: { base: "colors.$gray-300" },
      line: { base: "colors.$gray-100" },
      brand: { base: "colors.$blue-700" },
      onBrand: { base: "colors.$white" },
      onBrandMuted: { base: "colors.$glass" },
      note: { base: "colors.$cream-50" },
      danger: { base: "colors.$red-700" },
      accent: { base: "colors.$orange-500" },
      transparent: { base: "transparent" },
    },
  },
)

const config: YumCSSProperties = {}
const color = { $tokens: "semantic", $strict: false } as const
const space = { $tokens: "spacing", $strict: false } as const
const size = { $tokens: "sizes", $strict: false } as const
const position = { $tokens: "positions", $strict: false } as const

export const preset = define.preset(
  define.theme({ config, tokens: themed }),
  {
    strict: true,
    conditions: { ...presetConditions, narrow: "@media (max-width: 600px)" },
    properties: {
      display: true,
      position: true,
      boxSizing: true,
      textAlign: true,
      textDecoration: true,
      verticalAlign: true,
      whiteSpace: true,
      overflowWrap: true,
      listStyle: { none: "none" },
      cursor: { pointer: "pointer" },
      zIndex: { header: "999", nav: "998" },
      top: position,
      left: position,
      right: position,
      margin: space,
      marginInline: space,
      marginBlock: space,
      marginTop: space,
      marginLeft: space,
      marginRight: space,
      padding: space,
      paddingInline: space,
      paddingBlock: space,
      paddingLeft: space,
      // Also what the `body` global needs: a global's property outside this list is dropped without an error.
      paddingTop: space,
      width: size,
      minWidth: size,
      maxWidth: size,
      height: size,
      borderTopWidth: { $tokens: "borderWidths" },
      borderTopStyle: true,
      borderTopColor: color,
      borderBottomWidth: { $tokens: "borderWidths" },
      borderBottomStyle: true,
      borderBottomColor: color,
      borderWidth: { none: "0" },
      borderRadius: { $tokens: "radii" },
      boxShadow: { $tokens: "shadows" },
      color,
      backgroundColor: color,
      // Not strict: buttons take `inherit`.
      fontFamily: { $tokens: "fonts", $strict: false },
      fontSize: { $tokens: "fontSizes", $strict: false },
      fontWeight: { $tokens: "fontWeights" },
      lineHeight: { $tokens: "lineHeights" },
      letterSpacing: { wide: "0.075em" },
      transition: { color: "color 0.15s ease", width: "width 1s ease-out" },
    },
  },
  {
    globals: {
      body: {
        margin: 0,
        paddingTop: "header",
        fontFamily: "body",
        fontSize: "body",
        color: "text",
        backgroundColor: "page",
      },
      a: { color: "text", textDecoration: "none" },
    },
  },
)

/** The css instance: `sigil({ style: css })` compiles its `css.class` calls. */
export const css = createCss(preset)
