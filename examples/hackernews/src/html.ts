import { h, type ServiceFreeChild } from "sigil/dom"

/**
 * HN sends comments and profiles as HTML: `text<p>text`, `<a href rel>`,
 * `<i>`, `<pre><code>`. Both sources insert it with `innerHTML`; sigil has no
 * raw-HTML prop (the DOM host sets attributes, the server's tree host prints
 * escaped text), so this turns that small subset into views. They render the
 * same on the server and in the browser, so the thread hydrates, and a tag
 * outside the subset is dropped while its text stays: nothing from the API
 * reaches the page as markup.
 */

type Tag = "p" | "a" | "i" | "b" | "pre" | "code"

interface Node {
  readonly tag: Tag
  readonly href: string | undefined
  readonly children: Array<Node | string>
}

const tags = new Set<string>(["p", "a", "i", "b", "pre", "code"])

const named: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
}

/** Decodes the entities HN uses: named ones and `&#…;` / `&#x…;`. */
export const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X"))
      return String.fromCodePoint(Number.parseInt(body.slice(2), 16))
    if (body.startsWith("#"))
      return String.fromCodePoint(Number.parseInt(body.slice(1), 10))
    return named[body.toLowerCase()] ?? entity
  })

const hrefOf = (attributes: string): string | undefined => {
  const match = /href\s*=\s*"([^"]*)"/i.exec(attributes)
  if (match === null) return undefined
  const href = decodeEntities(match[1]!)
  return /^https?:\/\//i.test(href) ? href : undefined
}

/** HN's HTML as a tree of the allowed tags; `<p>` and `<pre>` close the paragraph before them. */
export const parse = (html: string): Array<Node | string> => {
  const root: Node = { tag: "p", href: undefined, children: [] }
  const stack: Array<Node> = [root]
  const top = () => stack[stack.length - 1]!
  for (const token of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+|<)/gi)) {
    const [, closing, name, attributes, text] = token
    if (text !== undefined) {
      top().children.push(decodeEntities(text))
      continue
    }
    const tag = name!.toLowerCase()
    if (!tags.has(tag)) continue
    if (closing === "/") {
      const at = stack.findLastIndex((node) => node.tag === tag)
      if (at > 0) stack.length = at
      continue
    }
    // A block never sits inside a paragraph: the browser's parser would close it there.
    if (tag === "p" || tag === "pre") stack.length = 1
    const node: Node = {
      tag: tag as Tag,
      href: tag === "a" ? hrefOf(attributes ?? "") : undefined,
      children: [],
    }
    top().children.push(node)
    stack.push(node)
  }
  return root.children
}

const inline = (node: Node | string): ServiceFreeChild => {
  if (typeof node === "string") return node
  const children = node.children.map(inline)
  switch (node.tag) {
    case "a":
      return node.href === undefined
        ? children
        : h.a(
            { href: node.href, rel: "nofollow noreferrer", target: "_blank" },
            ...children,
          )
    case "i":
      return h.i(...children)
    case "b":
      return h.b(...children)
    case "code":
      return h.code(...children)
    case "pre":
      return h.pre(...children)
    case "p":
      return h.p(...children)
  }
}

/**
 * The views of HN's HTML: text before the first `<p>` is a paragraph too,
 * as the browser would show it.
 */
export const fromHnHtml = (html: string): Array<ServiceFreeChild> => {
  const blocks: Array<ServiceFreeChild> = []
  let loose: Array<ServiceFreeChild> = []
  const flush = () => {
    if (loose.some((child) => typeof child !== "string" || child.trim() !== ""))
      blocks.push(h.p(...loose))
    loose = []
  }
  for (const node of parse(html)) {
    if (typeof node !== "string" && (node.tag === "p" || node.tag === "pre")) {
      flush()
      blocks.push(inline(node))
    } else loose.push(inline(node))
  }
  flush()
  return blocks
}
