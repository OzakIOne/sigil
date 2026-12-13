import { Effect, Schema } from "effect"
import { For } from "sigil/dom"
import { taskMachine, useMachine } from "sigil/machine"
import { Link, Outlet, type Route } from "sigil/router"
import { Notes } from "../Notes.ts"
import { noteRoute, notesRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * Adding a note is a task: a second click while the note is saved is
 * ignored. Notes.create invalidates the "notes" key: the list reloads in
 * place.
 */
const addNote = taskMachine({
  input: Schema.String,
  run: (title) => Notes.use((notes) => notes.create(title)),
})

export default Effect.fnUntraced(function* (
  notes: Route.MatchHandle<typeof notesRoute>,
) {
  const add = yield* useMachine(addNote)
  const adding = add.select((s) => s._tag === "Running")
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
        <button
          class={styles.button}
          disabled={adding}
          onClick={() =>
            add.send(addNote.run(`Note ${notes.data().length + 1}`))
          }
        >
          {() => (adding() ? "Adding…" : "Add note")}
        </button>
      </aside>
      <article>
        <Outlet />
      </article>
    </div>
  )
})
