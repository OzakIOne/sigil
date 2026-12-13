import { css } from "@sigil/design"

/**
 * The classes the ported apps share. effect/ui's examples style with
 * Tailwind class strings; here every value is a token of `@sigil/design`
 * (a value outside it does not type-check), compiled to atomic CSS.
 */
const buttonBase = {
  paddingBlock: "sm",
  paddingInline: "lg",
  borderRadius: "md",
  borderWidth: "hairline",
  borderStyle: "solid",
  fontWeight: "strong",
  cursor: "pointer",
} as const

export const styles = {
  app: css.class({
    maxWidth: "page",
    marginInline: "auto",
    paddingInline: "lg",
  }),
  header: css.class({
    display: "flex",
    gap: "lg",
    alignItems: "center",
    paddingBlock: "lg",
    borderBottomWidth: "hairline",
    borderBottomStyle: "solid",
    borderBottomColor: "line",
  }),
  nav: css.class({ display: "flex", gap: "md" }),
  link: css.class({
    color: "muted",
    textDecoration: "none",
    _hover: { color: "text" },
    "&[aria-current=page]": { color: "text", fontWeight: "strong" },
  }),
  page: css.class({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "xl",
    paddingBlock: "2xl",
  }),
  column: css.class({
    display: "flex",
    flexDirection: "column",
    gap: "md",
    width: "full",
    maxWidth: "narrow",
  }),
  row: css.class({ display: "flex", alignItems: "center", gap: "md" }),
  spread: css.class({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "md",
  }),
  title: css.class({ fontSize: "title", fontWeight: "strong", margin: 0 }),
  display: css.class({ fontSize: "display", fontWeight: "strong", margin: 0 }),
  muted: css.class({ color: "muted", margin: 0 }),
  error: css.class({ color: "down", margin: 0, fontSize: "small" }),
  ok: css.class({ color: "up" }),
  card: css.class({
    display: "flex",
    flexDirection: "column",
    gap: "sm",
    padding: "lg",
    backgroundColor: "panel",
    borderRadius: "lg",
    boxShadow: "raised",
  }),
  list: css.class({
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: "md",
  }),
  button: css.class(buttonBase, {
    backgroundColor: "text",
    color: "panel",
    borderColor: "text",
    _hover: { backgroundColor: "edge" },
    _disabled: { backgroundColor: "line", color: "muted", cursor: "pointer" },
  }),
  quiet: css.class(buttonBase, {
    backgroundColor: "panel",
    color: "text",
    borderColor: "line",
    _hover: { borderColor: "edge" },
  }),
  danger: css.class(buttonBase, {
    backgroundColor: "panel",
    color: "down",
    borderColor: "down",
  }),
  input: css.class({
    padding: "sm",
    borderWidth: "hairline",
    borderStyle: "solid",
    borderColor: "edge",
    borderRadius: "md",
    width: "full",
    boxSizing: "border-box",
    "&[aria-invalid=true]": { borderColor: "down" },
    _disabled: { backgroundColor: "control" },
  }),
  badge: css.class({
    paddingBlock: "xs",
    paddingInline: "sm",
    borderRadius: "full",
    fontSize: "caption",
    fontWeight: "strong",
    backgroundColor: "control",
  }),
  pre: css.class({ fontFamily: "mono", fontSize: "small", margin: 0 }),
}
