import { Schema } from "effect"
import { byPos } from "./order.ts"

/**
 * The board as it crosses the wire, as Schemas. Flat, as a database holds it:
 * a card names its list, so moving it is one field write on one row.
 */
export const List = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** Fractional key (order.ts): sorts between its neighbours. */
  pos: Schema.String,
})
export type List = typeof List.Type

export const Card = Schema.Struct({
  id: Schema.String,
  listId: Schema.String,
  title: Schema.String,
  pos: Schema.String,
})
export type Card = typeof Card.Type

export const Member = Schema.Struct({ id: Schema.String, name: Schema.String })
export type Member = typeof Member.Type

export const Board = Schema.Struct({
  title: Schema.String,
  lists: Schema.Array(List),
  cards: Schema.Array(Card),
  /**
   * The acknowledgement: ids of the writes this connection's client sent that
   * the board now reflects. A write is confirmed when its id shows up here,
   * in the same value that carries its effect.
   */
  applied: Schema.Array(Schema.String),
  /** Who has the board open, oldest first. */
  people: Schema.Array(Member),
})
export type Board = typeof Board.Type

export const emptyBoard: Board = {
  title: "",
  lists: [],
  cards: [],
  applied: [],
  people: [],
}

/**
 * Every write the board takes, one tagged union. Each carries a `mutation`
 * id minted by the tab; a create's mutation is the id of the row it makes.
 */
export const Write = Schema.Union([
  Schema.TaggedStruct("CreateList", {
    mutation: Schema.String,
    title: Schema.String,
    pos: Schema.String,
  }),
  Schema.TaggedStruct("CreateCard", {
    mutation: Schema.String,
    listId: Schema.String,
    title: Schema.String,
    pos: Schema.String,
  }),
  Schema.TaggedStruct("RenameBoard", {
    mutation: Schema.String,
    title: Schema.String,
  }),
  Schema.TaggedStruct("RenameList", {
    mutation: Schema.String,
    id: Schema.String,
    title: Schema.String,
  }),
  Schema.TaggedStruct("RenameCard", {
    mutation: Schema.String,
    id: Schema.String,
    listId: Schema.String,
    title: Schema.String,
  }),
  Schema.TaggedStruct("MoveList", {
    mutation: Schema.String,
    id: Schema.String,
    pos: Schema.String,
  }),
  Schema.TaggedStruct("MoveCard", {
    mutation: Schema.String,
    id: Schema.String,
    listId: Schema.String,
    pos: Schema.String,
  }),
  Schema.TaggedStruct("ArchiveList", {
    mutation: Schema.String,
    id: Schema.String,
  }),
  Schema.TaggedStruct("ArchiveCard", {
    mutation: Schema.String,
    id: Schema.String,
    listId: Schema.String,
  }),
])
export type Write = typeof Write.Type

/** Where a write's refusal is reported: its list, or the board. */
export const BOARD = "board"
export const whereOf = (write: Write): string => {
  switch (write._tag) {
    case "CreateCard":
    case "MoveCard":
    case "RenameCard":
    case "ArchiveCard":
      return write.listId
    case "RenameList":
      return write.id
    default:
      return BOARD
  }
}

/**
 * What `write` does to `board`, without checking anything: the browser's
 * guess (the optimistic overlay), and the server's commit once it has
 * checked the write. Lists and cards stay sorted by position.
 */
export const applyWrite = (board: Board, write: Write): Board => {
  const lists = (lists: ReadonlyArray<List>) => ({
    ...board,
    lists: [...lists].sort(byPos),
  })
  const cards = (cards: ReadonlyArray<Card>) => ({
    ...board,
    cards: [...cards].sort(byPos),
  })
  switch (write._tag) {
    case "CreateList":
      return lists([
        ...board.lists,
        { id: write.mutation, title: write.title, pos: write.pos },
      ])
    case "CreateCard":
      return cards([
        ...board.cards,
        {
          id: write.mutation,
          listId: write.listId,
          title: write.title,
          pos: write.pos,
        },
      ])
    case "RenameBoard":
      return { ...board, title: write.title }
    case "RenameList":
      return lists(
        board.lists.map((l) =>
          l.id === write.id ? { ...l, title: write.title } : l,
        ),
      )
    case "RenameCard":
      return cards(
        board.cards.map((c) =>
          c.id === write.id ? { ...c, title: write.title } : c,
        ),
      )
    case "MoveList":
      return lists(
        board.lists.map((l) =>
          l.id === write.id ? { ...l, pos: write.pos } : l,
        ),
      )
    case "MoveCard":
      return cards(
        board.cards.map((c) =>
          c.id === write.id
            ? { ...c, listId: write.listId, pos: write.pos }
            : c,
        ),
      )
    case "ArchiveList":
      return {
        ...board,
        lists: board.lists.filter((l) => l.id !== write.id),
        cards: board.cards.filter((c) => c.listId !== write.id),
      }
    case "ArchiveCard":
      return { ...board, cards: board.cards.filter((c) => c.id !== write.id) }
  }
}
