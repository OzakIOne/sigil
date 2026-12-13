import { Effect, Schema } from "effect"
import { marked } from "marked"
import { component, For, Show } from "sigil/render"
import { type Projected, useMachine, valueMachine } from "sigil/machine"
import { Link, type Route, type RouterShape } from "sigil/router"
import { type Accessor, onCleanup, watch } from "sigil/signal"
import { type Note, shortDate } from "./Notes.ts"
import { editRoute, newRoute, noteRoute, type layoutRoute } from "./routes.ts"

/**
 * Markdown as HTML. Solid writes `innerHTML={marked(body)}`; sigil's hosts
 * set attributes and known properties only, so the HTML goes in through a
 * `ref` and a watcher.
 */
export const Markdown = component(
  (props: { readonly source: Accessor<string>; readonly empty?: string }) => (
    <div
      class="text-with-markdown"
      ref={(element) =>
        watch(() => {
          const source = props.source()
          element.innerHTML =
            source === "" && props.empty !== undefined
              ? props.empty
              : marked.parse(source, { async: false })
        })
      }
    />
  ),
)

/** `EditButton`: "New" for a draft, "Edit" for a note. */
export const EditButton = (props: { readonly noteId?: number }) =>
  props.noteId === undefined ? (
    <Link to={newRoute} class="edit-button edit-button--solid" role="menuitem">
      New
    </Link>
  ) : (
    <Link
      to={editRoute}
      params={{ id: props.noteId }}
      class="edit-button edit-button--outline"
      role="menuitem"
    >
      Edit
    </Link>
  )

/**
 * `SearchField`: the search is the layout's `searchText`; typing replaces the
 * history entry. The layout's `setSearch` keeps the note being shown (`/notes/1?searchText=…`).
 */
export const SearchField = (props: {
  readonly match: Route.MatchHandle<typeof layoutRoute>
  readonly router: RouterShape
}) => (
  <form
    class="search"
    role="search"
    onSubmit={(event) => event.preventDefault()}
  >
    <label class="offscreen" for="sidebar-search-input">
      Search for a note by title
    </label>
    <input
      id="sidebar-search-input"
      placeholder="Search"
      value={() => props.match.search().searchText}
      onInput={(event) =>
        props.match.setSearch(
          { searchText: (event.target as HTMLInputElement).value },
          { replace: true },
        )
      }
    />
    <div
      class={() => `spinner ${props.router.pending() ? "spinner--active" : ""}`}
      role="progressbar"
      aria-label="Searching"
      aria-busy={() => String(props.router.pending())}
    />
  </form>
)

/** Whether a sidebar note shows its excerpt: one value, two events. */
const expanded = valueMachine({
  name: "sidebar-note",
  schema: Schema.Boolean,
  initial: false,
  events: { Toggle: {} },
  on: { Toggle: (open) => !open },
})

/**
 * `SidebarNote`. Its title flashes when it changes (Solid: a `createEffect`
 * comparing the title, a ref adding the class); the open note is the
 * `Link` marked active (`data-status`), styled in CSS.
 */
export const SidebarNote = component(
  (props: { readonly note: Projected<Note>; readonly now: number }) =>
    Effect.gen(function* () {
      const { note } = props
      const open = yield* useMachine(expanded)
      let item: HTMLElement | undefined
      let title = note.title
      watch(() => {
        if (note.title === title) return
        title = note.title
        item?.classList.add("flash")
      })
      onCleanup(() => {
        item = undefined
      })
      return (
        <div
          ref={(element) => {
            item = element
          }}
          onAnimationEnd={() => item?.classList.remove("flash")}
          class={() =>
            `sidebar-note-list-item ${open.value() ? "note-expanded" : ""}`
          }
        >
          <header class="sidebar-note-header">
            <strong>{() => note.title}</strong>
            <small>{() => shortDate(note.updatedAt, props.now)}</small>
          </header>
          <Link
            to={noteRoute}
            params={{ id: note.id }}
            class="sidebar-note-open"
          >
            Open note for preview
          </Link>
          <button
            class="sidebar-note-toggle-expand"
            aria-expanded={() => String(open.value())}
            onClick={() => open.send.Toggle()}
          >
            <img
              src={() =>
                open.value() ? "/chevron-up.svg" : "/chevron-down.svg"
              }
              width="10px"
              height="10px"
              alt={() => (open.value() ? "Collapse" : "Expand")}
            />
          </button>
          <Show when={open.value}>
            <p class="sidebar-note-excerpt">
              <Markdown source={() => note.body} empty="<i>No content</i>" />
            </p>
          </Show>
        </div>
      )
    }),
)

/** `NoteList`: the list, or why it is empty. */
export const NoteList = (props: {
  readonly notes: Accessor<ReadonlyArray<Projected<Note>>>
  readonly searchText: Accessor<string>
  readonly now: number
}) => (
  <Show
    when={() => props.notes().length > 0}
    fallback={
      <div class="notes-empty">
        {() =>
          props.searchText()
            ? `Couldn't find any notes titled "${props.searchText()}".`
            : "No notes created yet!"
        }
      </div>
    }
  >
    <ul class="notes-list">
      <For each={props.notes}>
        {(note) => (
          <li>
            <SidebarNote note={note} now={props.now} />
          </li>
        )}
      </For>
    </ul>
  </Show>
)
