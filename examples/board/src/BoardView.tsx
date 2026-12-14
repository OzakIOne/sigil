import { Effect } from "effect"
import { SecureRandom } from "effect/crypto"
import { component, For, Show } from "sigil/render"
import { type Projected, useMachine } from "sigil/machine"
import { boardMachine, shown } from "./board.ts"
import { dragMachine, makeDrag, type Over } from "./drag.ts"
import { AddForm, Editable } from "./Editable.tsx"
import { flip } from "./flip.ts"
import { keyAt } from "./order.ts"
import {
  BOARD,
  type Board,
  type Card,
  type Member,
  type Write,
} from "./types.ts"

/** A fresh id, for the rows and writes this tab makes. */
export const mintId = () =>
  SecureRandom.uuidV4Unsafe().replaceAll("-", "").slice(0, 16)

const ARROWS: Record<string, readonly [across: number, down: number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

// "quick-otter" → "QO"
const initials = (name: string) =>
  name
    .split("-")
    .map((part) => part[0]?.toUpperCase())
    .join("")

const cardsOf = (board: Board, listId: string) =>
  board.cards.filter((c) => c.listId === listId)

/**
 * The board. Everything on screen comes from one machine: `view` is a
 * projection of what it shows (the server's board with this tab's pending
 * writes on top), so a card that did not change keeps its element and its
 * bindings, and a write is one event.
 */
export const BoardView = component((props: { readonly me: Member }) =>
  Effect.gen(function* () {
    const board = yield* useMachine(boardMachine, {
      input: props.me,
      tools: {
        description: "The shared board: lists of cards.",
        events: {
          Received: false,
          Refused: false,
          Unconfirmed: false,
          Link: false,
        },
      },
    })
    const drag = yield* useMachine(dragMachine, { tools: false })
    const view = board.project((state) => shown(state))
    const errors = board.select((state) =>
      state._tag === "Loading" ? {} : state.errors,
    )
    const error = (where: string) => () => errors()[where]
    const link = board.select((state) => state.link)
    // What the page shows now, read in handlers.
    const now = () => shown(board.state())
    const change = (write: Write) => board.send.Change({ write })

    const write = {
      createList: (title: string) => {
        const lists = now().lists
        change({
          _tag: "CreateList",
          mutation: mintId(),
          title,
          pos: keyAt(lists, lists.length),
        })
      },
      createCard: (listId: string, title: string) => {
        const rows = cardsOf(now(), listId)
        change({
          _tag: "CreateCard",
          mutation: mintId(),
          listId,
          title,
          pos: keyAt(rows, rows.length),
        })
      },
      moveCard: (id: string, listId: string, pos: string) =>
        change({ _tag: "MoveCard", mutation: mintId(), id, listId, pos }),
      moveList: (id: string, pos: string) =>
        change({ _tag: "MoveList", mutation: mintId(), id, pos }),
    }

    // Alt+arrows on a focused card: the same write a drop makes.
    const nudge = (card: Card, across: number, down: number) => {
      const shownBoard = now()
      const lists = shownBoard.lists
      const target =
        lists[lists.findIndex((l) => l.id === card.listId) + across]
      if (!target) return
      const from = cardsOf(shownBoard, card.listId).findIndex(
        (c) => c.id === card.id,
      )
      const rows = cardsOf(shownBoard, target.id).filter(
        (c) => c.id !== card.id,
      )
      const to = Math.max(0, Math.min(rows.length, from + down))
      if (!across && to === from) return
      write.moveCard(card.id, target.id, keyAt(rows, to))
    }

    let root: HTMLElement | undefined
    const { grab } = makeDrag({
      root: () => root,
      over: drag.value,
      hover: (over) => drag.send.Hover({ over }),
      clear: () => drag.send.Clear(),
      drop: (over: Over) => {
        const shownBoard = now()
        if (over.kind === "list") {
          const rows = shownBoard.lists
          if (rows.findIndex((l) => l.id === over.id) === over.index) return
          write.moveList(
            over.id,
            keyAt(
              rows.filter((l) => l.id !== over.id),
              over.index,
            ),
          )
          return
        }
        const card = shownBoard.cards.find((c) => c.id === over.id)
        if (!card || !over.listId) return
        const from = cardsOf(shownBoard, card.listId).findIndex(
          (c) => c.id === card.id,
        )
        if (card.listId === over.listId && from === over.index) return
        const rows = cardsOf(shownBoard, over.listId).filter(
          (c) => c.id !== card.id,
        )
        write.moveCard(card.id, over.listId, keyAt(rows, over.index))
      },
    })
    const landsBefore = (
      kind: Over["kind"],
      id: string | null,
      listId?: string,
    ) => {
      const over = drag.value()
      return (
        !!over &&
        over.kind === kind &&
        over.beforeId === id &&
        (!listId || over.listId === listId)
      )
    }
    const gap =
      (base: string, on: () => boolean, extra = "gap-before") =>
      () =>
        on() ? `${base} ${extra}` : base

    // Where everything is, as one value: the slide follows it.
    flip(
      () => root,
      board.select((state) => {
        const b = shown(state)
        return (
          b.lists.map((l) => `${l.id}@${l.pos}`).join() +
          "|" +
          b.cards.map((c) => `${c.id}@${c.listId}@${c.pos}`).join()
        )
      }),
    )

    const CardView = (card: Projected<Card>) => (
      <li
        class={gap("card", () => landsBefore("card", card.id))}
        data-card={card.id}
        tabindex="0"
        onKeyDown={(e: KeyboardEvent) => {
          const step = e.altKey && e.target === e.currentTarget && ARROWS[e.key]
          if (!step) return
          e.preventDefault()
          const id = card.id
          nudge(card, step[0], step[1])
          // A card that changes list is a new element: give it the focus back.
          queueMicrotask(() =>
            root?.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus(),
          )
        }}
        onPointerDown={(e: PointerEvent) =>
          grab("card", e.currentTarget as HTMLElement, e)
        }
      >
        <Editable
          label="Card title"
          value={() => card.title}
          onCommit={(title) =>
            change({
              _tag: "RenameCard",
              mutation: mintId(),
              id: card.id,
              listId: card.listId,
              title,
            })
          }
        />
        <button
          type="button"
          class="archive"
          aria-label={() => `Archive card ${card.title}`}
          onClick={() =>
            change({
              _tag: "ArchiveCard",
              mutation: mintId(),
              id: card.id,
              listId: card.listId,
            })
          }
        >
          ×
        </button>
      </li>
    )

    const Alert = (props: { readonly message: () => string | undefined }) => (
      <Show when={() => props.message() !== undefined}>
        <p class="error" role="alert">
          {props.message}
        </p>
      </Show>
    )

    return (
      <div class="board" ref={(el) => (root = el)}>
        <Show
          when={board.select((state) => state._tag !== "Loading")}
          fallback={<p class="board-loading">Loading the board…</p>}
        >
          <header class="board-head">
            <h1>
              <Editable
                label="Board title"
                value={() => view().title}
                onCommit={(title) =>
                  change({ _tag: "RenameBoard", mutation: mintId(), title })
                }
              />
            </h1>
            <Alert message={error(BOARD)} />
            <Show when={() => link() !== "Open"}>
              <p class="link" role="status">
                {() =>
                  link() === "Reconnecting"
                    ? "Reconnecting… your changes are kept"
                    : "Connecting…"
                }
              </p>
            </Show>
            <ul class="people" aria-label="Here now">
              <For each={() => view().people}>
                {(person) => (
                  <li
                    class={person.id === props.me.id ? "me" : ""}
                    title={person.name}
                  >
                    {initials(person.name)}
                  </li>
                )}
              </For>
            </ul>
          </header>
          <main class="lists">
            <For each={() => view().lists}>
              {(list) => (
                <section
                  class={gap("list", () => landsBefore("list", list.id))}
                  data-list={list.id}
                  aria-label={() => list.title}
                >
                  <header
                    class="list-head"
                    onPointerDown={(e: PointerEvent) =>
                      grab(
                        "list",
                        (e.currentTarget as HTMLElement).parentElement!,
                        e,
                      )
                    }
                  >
                    <h2>
                      <Editable
                        label="List title"
                        value={() => list.title}
                        onCommit={(title) =>
                          change({
                            _tag: "RenameList",
                            mutation: mintId(),
                            id: list.id,
                            title,
                          })
                        }
                      />
                    </h2>
                    <button
                      type="button"
                      class="archive"
                      aria-label={() => `Archive list ${list.title}`}
                      onClick={() =>
                        change({
                          _tag: "ArchiveList",
                          mutation: mintId(),
                          id: list.id,
                        })
                      }
                    >
                      ×
                    </button>
                  </header>
                  <ol
                    class={gap(
                      "cards",
                      () => landsBefore("card", null, list.id),
                      "gap-end",
                    )}
                  >
                    <For
                      each={() =>
                        view().cards.filter((c) => c.listId === list.id)
                      }
                    >
                      {CardView}
                    </For>
                  </ol>
                  <Alert message={error(list.id)} />
                  <AddForm
                    label="Add a card"
                    onAdd={(title) => write.createCard(list.id, title)}
                  />
                </section>
              )}
            </For>
            <div class={gap("add-list", () => landsBefore("list", null))}>
              <AddForm label="Add a list" onAdd={write.createList} />
            </div>
          </main>
        </Show>
      </div>
    )
  }),
)
