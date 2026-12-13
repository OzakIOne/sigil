import { Effect } from "effect"
import { For } from "sigil/render"
import { valueMachine, useMachine } from "sigil/machine"
import { Link, Outlet, type Route } from "sigil/router"
import { createNote, Note } from "../api.ts"
import { noteRoute, notesRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * Adding a note is work with no value: its title is given at the submit, and
 * a second submit while the note is saved is ignored. `createNote` runs on
 * the server and invalidates the "notes" key: its answer carries the list's
 * new data, which the page shows without loading it again.
 */
const addNote = valueMachine({
  name: "add-note",
  task: {
    input: createNote.payload,
    success: Note,
    run: ({ input }) => createNote(input),
  },
})

export default Effect.fnUntraced(function* (
  notes: Route.MatchHandle<typeof notesRoute>,
) {
  const add = yield* useMachine(addNote, {
    tools: {
      run: "Adds a note with this title; the list shows it once saved.",
    },
  })
  const nextTitle = () => `Note ${notes.data().length + 1}`
  return (
    <div class={styles.split}>
      <aside>
        <ul class={styles.list}>
          <For each={notes.data} key={(note) => note.id}>
            {(note) => (
              <li>
                <Link
                  class={styles.link}
                  to={noteRoute}
                  params={{ id: note.id }}
                >
                  {note.title}
                </Link>
              </li>
            )}
          </For>
        </ul>
        {/* Without JavaScript the form posts to the server; with it, the machine runs the call. */}
        <form {...createNote.form((input) => add.run(input))}>
          <input
            class={styles.input}
            name="title"
            aria-label="Title"
            required
            value={nextTitle}
          />
          <button class={styles.button} type="submit" disabled={add.running}>
            {() => (add.running() ? "Adding…" : "Add note")}
          </button>
        </form>
      </aside>
      <article>
        <Outlet />
      </article>
    </div>
  )
})
