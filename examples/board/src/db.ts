import { between, isKey } from "./order.ts"
import {
  applyWrite,
  type Board,
  type Card,
  type List,
  type Member,
  type Write,
} from "./types.ts"

/**
 * The board and the only place its rules live: the dev server's store
 * (server.ts), in the dev server and in the tests. Plain synchronous code,
 * so a commit is atomic. Nothing a write does is answered by the write: it
 * changes the board, every watcher is told, and the next view is the answer,
 * including, for the client that sent it, the write's id in `applied`.
 */

/** A list holds at most this many cards. Checked here and nowhere else. */
export const LIST_LIMIT = 8
/** How many of a client's mutation ids the board remembers. */
const APPLIED_KEPT = 32

/** A write the board refused; the message is for the person who made it. */
// @effect-diagnostics-next-line extendsNativeError:off -- thrown by plain synchronous code
export class Rejected extends Error {
  override readonly name = "Rejected"
}

const ID = /^[a-z0-9]{6,24}$/

export const seed = (): Board => {
  const lists: Array<List> = []
  const cards: Array<Card> = []
  let listPos: string | undefined
  const list = (id: string, title: string, titles: ReadonlyArray<string>) => {
    lists.push({ id, title, pos: (listPos = between(listPos)) })
    let pos: string | undefined
    titles.forEach((cardTitle, i) =>
      cards.push({
        id: `${id}card${i}`,
        listId: id,
        title: cardTitle,
        pos: (pos = between(pos)),
      }),
    )
  }
  list("seedtodo", "To do", [
    "Drag me to another list",
    "Open this page in a second tab",
    "Rename a card",
  ])
  list("seeddoing", "Doing", ["Add a card below"])
  list("seeddone", "Done", [])
  return { title: "Board", lists, cards, applied: [], people: [] }
}

export interface Db {
  /** The board as `client` sees it: its own acknowledged writes in `applied`. */
  readonly view: (client: string | null) => Board
  /** Checks and applies `write`; throws `Rejected` and changes nothing when it is refused. */
  readonly commit: (client: string, write: Write) => void
  /** Present until the returned leave is called. */
  readonly join: (member: Member) => () => void
  /** Calls `listener` after every commit, join and leave; returns the unsubscribe. */
  readonly subscribe: (listener: () => void) => () => void
}

export const makeDb = (initial: Board = seed()): Db => {
  let board = initial
  const applied = new Map<string, ReadonlyArray<string>>()
  const members = new Map<string, { readonly member: Member }>()
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of Array.from(listeners)) listener()
  }

  const title = (title: string) => {
    const trimmed = title.trim()
    if (!trimmed) throw new Rejected("A title can't be empty")
    return trimmed.slice(0, 120)
  }
  const checkPos = (pos: string) => {
    if (!isKey(pos)) throw new Rejected("Bad position")
  }
  const listOf = (id: string) => {
    const list = board.lists.find((l) => l.id === id)
    if (list === undefined) throw new Rejected("That list was archived")
    return list
  }
  const cardOf = (id: string) => {
    const card = board.cards.find((c) => c.id === id)
    if (card === undefined) throw new Rejected("That card was archived")
    return card
  }
  const room = (list: List, except?: string) => {
    const held = board.cards.filter(
      (c) => c.listId === list.id && c.id !== except,
    )
    if (held.length >= LIST_LIMIT)
      throw new Rejected(`"${list.title}" is full (${LIST_LIMIT} cards)`)
  }

  /** Checks `write` and returns it with its titles trimmed. */
  const check = (write: Write): Write | undefined => {
    switch (write._tag) {
      case "CreateList":
        checkPos(write.pos)
        if (board.lists.some((l) => l.id === write.mutation)) return undefined
        return { ...write, title: title(write.title) }
      case "CreateCard":
        checkPos(write.pos)
        if (board.cards.some((c) => c.id === write.mutation)) return undefined
        room(listOf(write.listId))
        return { ...write, title: title(write.title) }
      case "RenameBoard":
        return { ...write, title: title(write.title) }
      case "RenameList":
        listOf(write.id)
        return { ...write, title: title(write.title) }
      case "RenameCard":
        cardOf(write.id)
        return { ...write, title: title(write.title) }
      case "MoveList":
        checkPos(write.pos)
        listOf(write.id)
        return write
      case "MoveCard": {
        checkPos(write.pos)
        const card = cardOf(write.id)
        const list = listOf(write.listId)
        if (card.listId !== write.listId) room(list, write.id)
        return write
      }
      // Archiving what another tab already archived: the board already says it.
      case "ArchiveList":
        return board.lists.some((l) => l.id === write.id) ? write : undefined
      case "ArchiveCard":
        return board.cards.some((c) => c.id === write.id) ? write : undefined
    }
  }

  return {
    view: (client) => ({
      ...board,
      applied: client === null ? [] : [...(applied.get(client) ?? [])],
      people: [...members.values()].map((entry) => entry.member),
    }),
    commit: (client, write) => {
      if (!ID.test(client)) throw new Rejected("Bad client id")
      if (!ID.test(write.mutation)) throw new Rejected("Bad id")
      const mine = applied.get(client) ?? []
      // A retry of a write that landed does nothing.
      if (mine.includes(write.mutation)) return
      const checked = check(write)
      if (checked !== undefined) board = applyWrite(board, checked)
      applied.set(client, [...mine, write.mutation].slice(-APPLIED_KEPT))
      changed()
    },
    join: (member) => {
      // The entry belongs to this connection: a reconnect joins again before
      // the dead connection's leave runs, and that late leave removes nothing.
      const entry = { member }
      members.set(member.id, entry)
      changed()
      return () => {
        if (members.get(member.id) !== entry) return
        members.delete(member.id)
        changed()
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
