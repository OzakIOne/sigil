import { Effect, Schema } from "effect"
import { For } from "sigil/dom"
import { valueMachine, useMachine } from "sigil/machine"
import { Link, Outlet, type Route } from "sigil/router"
import { Notes } from "../Notes.ts"
import { noteRoute, notesRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

export default Effect.fnUntraced(function* (
  notes: Route.MatchHandle<typeof notesRoute>,
) {
  /**
   * Adding a note is work with no value: a second click while the note is
   * saved is ignored. It is titled after the list it is added to, and
   * Notes.create invalidates the "notes" key: the list reloads in place.
   */
  const addNote = valueMachine({
    value: Schema.Void,
    initial: undefined,
    run: () =>
      Notes.use((all) => all.create(`Note ${notes.data().length + 1}`)),
  })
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
          onClick={() => add.send(addNote.run)}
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
