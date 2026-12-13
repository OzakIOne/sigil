import { type Accessor, watch } from "sigil/signal"

/**
 * The slide. When the board's arrangement changes, every card and list that
 * ends up somewhere else travels there from where it was. One path for every
 * cause: this tab's drop, another tab's move, a refused write going back.
 *
 * sigil has no "before the DOM changes" hook (Solid's split effect measures
 * on both sides of the update), so this keeps where each element was after
 * the last change, measured in the board's own coordinates (its horizontal
 * scroll does not count as a move), and after each change compares.
 */

const MOVING = "[data-card], [data-list]"

interface Place {
  readonly x: number
  readonly y: number
}

const placesOf = (root: HTMLElement): Map<string, Place> => {
  const places = new Map<string, Place>()
  const origin = root.getBoundingClientRect()
  const scroller = root.querySelector<HTMLElement>(".lists")
  const scrollX = scroller?.scrollLeft ?? 0
  for (const el of root.querySelectorAll<HTMLElement>(MOVING)) {
    if (el.dataset["lifted"] !== undefined) continue
    const rect = el.getBoundingClientRect()
    places.set(keyOf(el), {
      x: rect.left - origin.left + scrollX,
      y: rect.top - origin.top,
    })
  }
  return places
}

const keyOf = (el: HTMLElement) =>
  el.dataset["card"] !== undefined
    ? `card:${el.dataset["card"]}`
    : `list:${el.dataset["list"]}`

const slide = (el: Element, dx: number, dy: number) => {
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
  for (const running of el.getAnimations())
    if (running.id === "flip") running.cancel()
  el.animate(
    [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
    { id: "flip", duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" },
  )
}

// Where an element was let go: a dropped card slides from under the pointer.
const released = new WeakMap<Element, DOMRect>()

/** Says `el` was at `from` a moment ago (a drop): its next slide starts there. */
export const releaseFrom = (el: Element, from: DOMRect) => {
  released.set(el, from)
  requestAnimationFrame(() => {
    if (released.get(el) !== from) return
    released.delete(el)
    const to = el.getBoundingClientRect()
    slide(el, from.left - to.left, from.top - to.top)
  })
}

/**
 * Slides the cards and lists under `root` whenever `arrangement` changes;
 * call it in a component body (the watcher is the component's).
 */
export const flip = (
  root: () => HTMLElement | undefined,
  arrangement: Accessor<unknown>,
) => {
  let last: Map<string, Place> | undefined
  watch(() => {
    arrangement()
    // After this flush has updated the DOM.
    queueMicrotask(() => {
      const el = root()
      if (el === undefined) return
      const now = placesOf(el)
      const origin = el.getBoundingClientRect()
      const scrollX = el.querySelector<HTMLElement>(".lists")?.scrollLeft ?? 0
      if (last !== undefined)
        for (const moving of el.querySelectorAll<HTMLElement>(MOVING)) {
          const key = keyOf(moving)
          const to = now.get(key)
          const drop = released.get(moving)
          released.delete(moving)
          if (to === undefined) continue
          if (drop !== undefined) {
            slide(
              moving,
              drop.left - (to.x + origin.left - scrollX),
              drop.top - (to.y + origin.top),
            )
            continue
          }
          const from = last.get(key)
          if (from !== undefined) slide(moving, from.x - to.x, from.y - to.y)
        }
      last = now
    })
  })
}
