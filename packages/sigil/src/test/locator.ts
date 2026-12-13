/**
 * Locators find elements the way a user does: by ARIA role and accessible
 * name, by label, by text. They see only what is shown (not `hidden`,
 * `aria-hidden` or `display: none`), unless `{ hidden: true }` says otherwise.
 */

/** A string matches the normalized text exactly; a RegExp is tested against it. */
export type TextMatch = string | RegExp

export interface Locator {
  /** How a failure names it: `role("button", { name: "Sign in" })`. */
  readonly description: string
  /** Every element it matches under `root`, in document order. */
  readonly all: (root: ParentNode) => ReadonlyArray<Element>
  /** The same locator, matching only inside the one element `scope` matches. */
  readonly in: (scope: Locator) => Locator
}

const make = (
  description: string,
  all: (root: ParentNode) => ReadonlyArray<Element>,
): Locator => ({
  description,
  all,
  in: (scope) =>
    make(`${description} in ${scope.description}`, (root) => {
      const scopes = scope.all(root)
      return scopes.length === 1 ? all(scopes[0]!) : []
    }),
})

const normalize = (text: string) => text.replace(/\s+/g, " ").trim()

const matches = (match: TextMatch, text: string) =>
  typeof match === "string"
    ? normalize(text) === normalize(match)
    : match.test(normalize(text))

const show = (match: TextMatch) =>
  typeof match === "string" ? JSON.stringify(match) : String(match)

/** Whether `element` is shown: attached, and neither it nor an ancestor is hidden. */
export const isVisible = (element: Element): boolean => {
  if (!element.isConnected) return false
  for (let el: Element | null = element; el !== null; el = el.parentElement) {
    if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true")
      return false
    const style = el.ownerDocument.defaultView?.getComputedStyle(el)
    if (style?.display === "none" || style?.visibility === "hidden")
      return false
  }
  return true
}

const textInputTypes = new Set([
  "",
  "text",
  "email",
  "tel",
  "url",
  "search",
  "password",
])

/** The element's ARIA role: its `role` attribute, else the HTML element's implicit one. */
export const roleOf = (element: Element): string | undefined => {
  const explicit = element.getAttribute("role")?.trim().split(/\s+/)[0]
  if (explicit) return explicit
  const tag = element.localName
  switch (tag) {
    case "button":
      return "button"
    case "a":
      return element.hasAttribute("href") ? "link" : undefined
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return "heading"
    case "ul":
    case "ol":
      return "list"
    case "li":
      return "listitem"
    case "nav":
      return "navigation"
    case "main":
      return "main"
    case "aside":
      return "complementary"
    case "header":
      return element.closest("article, aside, main, nav, section") === null
        ? "banner"
        : undefined
    case "footer":
      return element.closest("article, aside, main, nav, section") === null
        ? "contentinfo"
        : undefined
    case "section":
      return element.hasAttribute("aria-label") ||
        element.hasAttribute("aria-labelledby")
        ? "region"
        : undefined
    case "article":
      return "article"
    case "form":
      return "form"
    case "dialog":
      return "dialog"
    case "textarea":
      return "textbox"
    case "select":
      return element.hasAttribute("multiple") ? "listbox" : "combobox"
    case "option":
      return "option"
    case "img":
      return element.getAttribute("alt") === "" ? "presentation" : "img"
    case "table":
      return "table"
    case "tr":
      return "row"
    case "td":
      return "cell"
    case "th":
      return "columnheader"
    case "progress":
      return "progressbar"
    case "p":
      return "paragraph"
    case "input": {
      const type = (element.getAttribute("type") ?? "").toLowerCase()
      if (
        type === "button" ||
        type === "submit" ||
        type === "reset" ||
        type === "image"
      )
        return "button"
      if (type === "checkbox") return "checkbox"
      if (type === "radio") return "radio"
      if (type === "range") return "slider"
      if (type === "number") return "spinbutton"
      if (type === "hidden") return undefined
      return textInputTypes.has(type)
        ? element.hasAttribute("list")
          ? "combobox"
          : "textbox"
        : undefined
    }
    default:
      return undefined
  }
}

/** The text a user sees inside `node`, skipping hidden descendants. */
const shownText = (node: Node, hidden: boolean, top = true): string => {
  if (node.nodeType === 3) return node.textContent ?? ""
  if (node.nodeType !== 1) return ""
  const element = node as Element
  if (
    !hidden &&
    !top &&
    (element.hasAttribute("hidden") ||
      element.getAttribute("aria-hidden") === "true")
  )
    return ""
  const label = element.getAttribute("aria-label")
  if (label !== null && label.trim() !== "") return label
  if (element.localName === "img") return element.getAttribute("alt") ?? ""
  return Array.from(node.childNodes, (child) =>
    shownText(child, hidden, false),
  ).join("")
}

const byIds = (element: Element, ids: string) =>
  ids
    .split(/\s+/)
    .map((id) => element.ownerDocument.getElementById(id))
    .filter((el): el is HTMLElement => el !== null)
    .map((el) => shownText(el, true))
    .join(" ")

/** The text of the labels of a form control: `aria-labelledby`, `aria-label`, `<label for>` or a wrapping `<label>`. */
export const labelOf = (element: Element): string | undefined => {
  const labelledBy = element.getAttribute("aria-labelledby")
  if (labelledBy !== null) return byIds(element, labelledBy)
  const label = element.getAttribute("aria-label")
  if (label !== null && label.trim() !== "") return label
  const labels = (element as HTMLInputElement).labels
  if (labels !== undefined && labels !== null && labels.length > 0)
    return Array.from(labels, (label) => shownText(label, false)).join(" ")
  return undefined
}

const nameFromContent = new Set([
  "button",
  "link",
  "heading",
  "tab",
  "menuitem",
  "option",
  "cell",
  "columnheader",
  "listitem",
  "checkbox",
  "radio",
  "switch",
  "treeitem",
  "tooltip",
])

/** The element's accessible name (a simplified accname: labels, then content for roles named by it, then `title`). */
export const nameOf = (element: Element): string => {
  const label = labelOf(element)
  if (label !== undefined) return normalize(label)
  const role = roleOf(element)
  if (element.localName === "input") {
    const type = (element.getAttribute("type") ?? "").toLowerCase()
    if (type === "button" || type === "submit" || type === "reset")
      return normalize(
        (element as HTMLInputElement).value ||
          (type === "submit" ? "Submit" : type === "reset" ? "Reset" : ""),
      )
  }
  if (role !== undefined && nameFromContent.has(role))
    return normalize(shownText(element, false))
  if (element.localName === "img")
    return normalize(element.getAttribute("alt") ?? "")
  return normalize(element.getAttribute("title") ?? "")
}

export interface RoleOptions {
  /** The accessible name: a string matches it exactly (whitespace normalized), a RegExp is tested. */
  readonly name?: TextMatch
  /** Also match hidden elements. */
  readonly hidden?: boolean
}

const shown = (hidden: boolean | undefined) => (element: Element) =>
  hidden === true || isVisible(element)

const elements = (root: ParentNode) => Array.from(root.querySelectorAll("*"))

/** Elements of ARIA `role` (explicit or implicit), with `name` as accessible name: `role("button", { name: "Sign in" })`. */
export const role = (role: string, options: RoleOptions = {}): Locator =>
  make(
    `role(${JSON.stringify(role)}${options.name === undefined ? "" : `, { name: ${show(options.name)} }`})`,
    (root) =>
      elements(root).filter(
        (element) =>
          roleOf(element) === role &&
          shown(options.hidden)(element) &&
          (options.name === undefined ||
            matches(options.name, nameOf(element))),
      ),
  )

/** Form controls whose label matches: `label("Name")`. */
export const label = (
  text: TextMatch,
  options: { readonly hidden?: boolean } = {},
): Locator =>
  make(`label(${show(text)})`, (root) =>
    elements(root).filter((element) => {
      if (!shown(options.hidden)(element)) return false
      const label = labelOf(element)
      return label !== undefined && matches(text, label)
    }),
  )

/**
 * The innermost elements whose shown text matches: `text("Pick a note.")`
 * finds the `<p>`, not its section.
 */
export const text = (
  match: TextMatch,
  options: { readonly hidden?: boolean } = {},
): Locator =>
  make(`text(${show(match)})`, (root) => {
    const found = elements(root).filter(
      (element) =>
        element.localName !== "script" &&
        element.localName !== "style" &&
        shown(options.hidden)(element) &&
        matches(match, shownText(element, options.hidden === true)),
    )
    return found.filter(
      (element) =>
        !found.some((other) => other !== element && element.contains(other)),
    )
  })

/** How a candidate is shown in a failure: its tag, role, name and text. */
export const describe = (element: Element): string => {
  const role = roleOf(element)
  const name = nameOf(element)
  const text = normalize(shownText(element, false))
  return `<${element.localName}>${role === undefined ? "" : ` role=${role}`}${name === "" ? "" : ` name=${JSON.stringify(name)}`}${text === "" || text === name ? "" : ` text=${JSON.stringify(text.slice(0, 80))}`}${isVisible(element) ? "" : " (hidden)"}`
}
