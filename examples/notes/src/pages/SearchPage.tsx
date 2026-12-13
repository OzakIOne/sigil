import { For } from "sigil/render"
import { Link, type Route } from "sigil/router"
import { noteRoute, searchRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

export default function SearchPage(
  match: Route.MatchHandle<typeof searchRoute>,
) {
  return (
    <section>
      <h1>Search</h1>
      <input
        class={styles.input}
        value={() => match.search().q}
        placeholder="Filter titles"
        onInput={(event) =>
          match.setSearch(
            { q: (event.target as HTMLInputElement).value, page: 1 },
            { replace: true },
          )
        }
      />
      <p role="status" class={styles.muted}>
        {() => `page ${match.search().page} · ${match.data().length} result(s)`}
      </p>
      <ul>
        <For
          each={match.data}
          key={(note) => note.id}
          fallback={<li>No match.</li>}
        >
          {(note) => (
            <li>
              <Link class={styles.link} to={noteRoute} params={{ id: note.id }}>
                {note.title}
              </Link>
            </li>
          )}
        </For>
      </ul>
      <button
        class={styles.button}
        onClick={() => match.setSearch({ page: match.search().page + 1 })}
      >
        Next page
      </button>
    </section>
  )
}
