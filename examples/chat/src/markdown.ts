/**
 * Enough markdown for a reply: a block is a paragraph, a fenced code block or
 * one bullet. What matters is the shape: a list of blocks of which only the
 * last one grows (from Solid's chat-client).
 */
export type Kind = "p" | "pre" | "li"

export interface Block {
  /** `<message id>.<index>`: a block keeps its key, and so its element, as the reply grows. */
  readonly id: string
  readonly kind: Kind
  readonly text: string
}

/** Splits text at a blank line (outside a fence) and at each bullet. */
export const splitBlocks = (text: string): Array<string> => {
  const blocks: Array<string> = []
  let lines: Array<string> = []
  let fenced = false
  let gap = false
  for (const line of text.split("\n")) {
    const blank = !fenced && line.trim() === ""
    const bullet = !fenced && line.startsWith("- ")
    if (lines.length && ((gap && !blank) || bullet)) {
      blocks.push(lines.join("\n"))
      lines = []
    }
    if (line.startsWith("```")) fenced = !fenced
    lines.push(line)
    gap = blank
  }
  if (lines.length) blocks.push(lines.join("\n"))
  return blocks
}

const kindOf = (text: string): Kind =>
  text.startsWith("```") ? "pre" : text.startsWith("- ") ? "li" : "p"

export const blocksOf = (id: string, text: string): ReadonlyArray<Block> =>
  text === ""
    ? []
    : splitBlocks(text).map((part, i) => ({
        id: `${id}.${i}`,
        kind: kindOf(part),
        text: part,
      }))

/** The code inside a fence, with the fence lines removed. */
export const unfence = (block: string): string =>
  block.replace(/^```[^\n]*\n?/, "").replace(/\n?```\s*$/, "")
