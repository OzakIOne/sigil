import { Effect, Schema } from "effect"
import { For } from "sigil/dom"
import { valueMachine, useMachine } from "sigil/machine"
import { Link, Outlet, type Route } from "sigil/router"
import { Note, Notes } from "../Notes.ts"
import { noteRoute, notesRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * Adding a note is work with no value: its title is given at the click, and a
 * second click while the note is saved is ignored. Notes.create invalidates
 * the "notes" key: the list reloads in place.
 */
const addNote = valueMachine({
  schema: Schema.Void,
  initial: undefined,
  task: {
    input: Schema.Struct({ title: Schema.String }),
    success: Note,
    run: ({ input }) => Notes.use((all) => all.create(input.title)),
  },
})

export default Effect.fnUntraced(function* (
  notes: Route.MatchHandle<typeof notesRoute>,
) {
  const add = yield* useMachine(addNote, {
    name: "add-note",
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
        <button
          class={styles.button}
          disabled={add.running}
          onClick={() => add.run({ title: nextTitle() })}
        >
          {() => (add.running() ? "Adding…" : "Add note")}
        </button>
      </aside>
      <article>
        <Outlet />
      </article>
    </div>
  )
})
