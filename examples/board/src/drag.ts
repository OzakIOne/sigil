import { Schema } from "effect"
import { valueMachine } from "sigil/machine"
import { releaseFrom } from "./flip.ts"

/**
 * Dragging, with pointer events: mouse, pen and touch alike. A drag is not a
 * write until the pointer comes up; one that is cancelled never was.
 *
 * Where a dragged row would land (`Over`) is state: the drag machine's value,
 * read by every row to open a gap. The pointer work around it is the host's:
 * measuring rows, lifting the element out of the flow, window listeners for
 * the length of one drag. `grab` does that and tells the machine.
 */

export const Kind = Schema.Literals(["card", "list"])
export type Kind = typeof Kind.Type

export const Over = Schema.Struct({
  kind: Kind,
  /** The row being dragged. */
  id: Schema.String,
  /** The list a card would land in. */
  listId: Schema.optionalKey(Schema.String),
  /** The row it would land in front of; null for the end. */
  beforeId: Schema.NullOr(Schema.String),
  /** Where that is, counting the rows that are not being dragged. */
  index: Schema.Number,
})
export type Over = typeof Over.Type

export const dragMachine = valueMachine({
  name: "drag",
  schema: Schema.NullOr(Over),
  initial: null,
  events: { Hover: { over: Over }, Clear: {} },
  on: { Hover: (_, { over }) => over, Clear: () => null },
})

const idOf = (el: Element, kind: Kind) => (el as HTMLElement).dataset[kind]!

/** How far the pointer travels before a press becomes a drag and not a click. */
const SLOP = 5

export interface DragOptions {
  readonly root: () => HTMLElement | undefined
  readonly over: () => Over | null
  readonly hover: (over: Over) => void
  readonly clear: () => void
  readonly drop: (over: Over) => void
}

export const makeDrag = (options: DragOptions) => {
  const locate = (
    kind: Kind,
    el: HTMLElement,
    x: number,
    y: number,
    gap: number,
  ): Over => {
    const root = options.root()!
    const id = idOf(el, kind)
    const current = options.over()
    const lists = [...root.querySelectorAll<HTMLElement>("[data-list]")]
    // Rows are measured where they would be with no gap open, or the gap
    // would change the answer and the two would chase each other.
    const place = (
      rows: ReadonlyArray<HTMLElement>,
      horizontal: boolean,
      open: Over | null,
    ) => {
      let shift = 0
      for (let index = 0; index < rows.length; index++) {
        const rect = rows[index]!.getBoundingClientRect()
        if (open && open.beforeId === idOf(rows[index]!, kind)) shift = gap
        const middle = horizontal
          ? rect.left - shift + rect.width / 2
          : rect.top - shift + rect.height / 2
        if ((horizontal ? x : y) < middle) return index
      }
      return rows.length
    }
    if (kind === "list") {
      const rows = lists.filter((list) => list !== el)
      const index = place(rows, true, current)
      return {
        kind,
        id,
        index,
        beforeId: rows[index] ? idOf(rows[index], kind) : null,
      }
    }
    // The list under the pointer, or the nearest one sideways.
    let list = lists[0]!
    let nearest = Infinity
    for (const candidate of lists) {
      const rect = candidate.getBoundingClientRect()
      const distance =
        x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0
      if (distance < nearest) [nearest, list] = [distance, candidate]
    }
    const listId = idOf(list, "list")
    const rows = [...list.querySelectorAll<HTMLElement>("[data-card]")].filter(
      (row) => row !== el,
    )
    const index = place(
      rows,
      false,
      current?.listId === listId ? current : null,
    )
    return {
      kind,
      id,
      listId,
      index,
      beforeId: rows[index] ? idOf(rows[index], kind) : null,
    }
  }

  /** A `pointerdown` handler for the element that carries `data-card` / `data-list`. */
  const grab = (kind: Kind, el: HTMLElement, e: PointerEvent) => {
    if (
      e.button !== 0 ||
      (e.target as Element).closest("input, .archive, form")
    )
      return
    const startX = e.clientX
    const startY = e.clientY
    const pointer = e.pointerId
    let lifted:
      { dx: number; dy: number; gap: number; style: string } | undefined

    const lift = () => {
      const rect = el.getBoundingClientRect()
      const root = options.root()!
      const gap = (kind === "card" ? rect.height : rect.width) + 8
      lifted = {
        dx: startX - rect.left,
        dy: startY - rect.top,
        gap,
        style: el.style.cssText,
      }
      root.style.setProperty("--gap", `${gap}px`)
      root.classList.add("dragging")
      Object.assign(el.style, {
        position: "fixed",
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        zIndex: "10",
        pointerEvents: "none",
      })
      el.dataset["lifted"] = ""
      try {
        el.setPointerCapture(pointer)
      } catch {
        // a pointer that is already gone cannot be captured
      }
    }

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      if (!lifted) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < SLOP) return
        lift()
      }
      el.style.left = `${e.clientX - lifted!.dx}px`
      el.style.top = `${e.clientY - lifted!.dy}px`
      options.hover(locate(kind, el, e.clientX, e.clientY, lifted!.gap))
    }

    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("keydown", escape, true)
      if (!lifted) return // a click: the page handles it
      const target = options.over()
      const from = el.getBoundingClientRect()
      el.style.cssText = lifted.style
      delete el.dataset["lifted"]
      options.root()?.classList.remove("dragging")
      if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
      // The press ended a drag, so the click it would also be is not one.
      window.addEventListener("click", stop, { capture: true, once: true })
      requestAnimationFrame(() =>
        window.removeEventListener("click", stop, { capture: true }),
      )
      releaseFrom(el, from)
      options.clear()
      if (drop && target) options.drop(target)
    }
    const stop = (e: Event) => e.stopPropagation()
    const up = (e: PointerEvent) => e.pointerId === pointer && finish(true)
    const cancel = (e: PointerEvent) => e.pointerId === pointer && finish(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !lifted) return
      e.preventDefault()
      e.stopPropagation()
      finish(false)
    }
    // On the window: a fast pointer is off the element before the first move.
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("keydown", escape, true)
  }

  return { grab }
}
