import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { For } from "sigil/dom"
import { useMachine } from "sigil/machine"
import { Link, Outlet, type Route } from "sigil/router"
import { Notes } from "../Notes.ts"
import { noteRoute, notesRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

const AddState = State({ Idle: {}, Adding: { title: Schema.String } })
const AddEvent = Event({ Add: { title: Schema.String }, Added: {} })

/**
 * Adding a note is a state: Adding has no transition for Add, so a second
 * click while the note is saved is ignored. Notes.create invalidates the
 * "notes" key: the list reloads in place.
 */
const addNote = Machine.make({
  state: AddState,
  event: AddEvent,
  initial: AddState.Idle,
})
  .on(AddState.Idle, AddEvent.Add, ({ event }) =>
    AddState.Adding({ title: event.title }),
  )
  .task(
    AddState.Adding,
    ({ state }) => Notes.use((notes) => notes.create(state.title)),
    { onSuccess: () => AddEvent.Added },
  )
  .on(AddState.Adding, AddEvent.Added, () => AddState.Idle)

export default Effect.fnUntraced(function* (
  notes: Route.MatchHandle<typeof notesRoute>,
) {
  const add = yield* useMachine(addNote)
  const adding = add.select((s) => s._tag === "Adding")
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
            add.send(AddEvent.Add({ title: `Note ${notes.data().length + 1}` }))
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
