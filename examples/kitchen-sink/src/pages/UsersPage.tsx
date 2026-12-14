import { For } from "sigil/render"
import { Link, Outlet, type Route } from "sigil/router"
import { computed } from "sigil/signal"
import { SortBy } from "../Api.ts"
import { usersRoute, userRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

const pageSize = 4

/**
 * Sort, filter and page are URL state: the page writes them with
 * `setSearch` and reads them back from `match.search()`. Sorting reloads
 * (`sortBy` is a loader dep); filtering and paging work on the loaded list.
 */
export const UsersLayout = (match: Route.MatchHandle<typeof usersRoute>) => {
  const filtered = computed(() => {
    const filter = match.search().filterBy.toLowerCase()
    return match
      .data()
      .filter((user) => user.name.toLowerCase().includes(filter))
  })
  const pages = computed(() =>
    Math.max(1, Math.ceil(filtered().length / pageSize)),
  )
  const page = computed(() => Math.min(match.search().page, pages()))
  const shown = computed(() =>
    filtered().slice((page() - 1) * pageSize, page() * pageSize),
  )
  return (
    <div class={styles.split}>
      <div>
        <label class={styles.row}>
          Sort by
          <select
            class={styles.input}
            value={() => match.search().sortBy}
            onChange={(event) =>
              match.setSearch(
                {
                  sortBy:
                    SortBy.literals.find(
                      (value) =>
                        value === (event.target as HTMLSelectElement).value,
                    ) ?? "name",
                },
                { replace: true },
              )
            }
          >
            {SortBy.literals.map((value) => (
              // `value` on the select is set before its options exist, so each option says if it is selected.
              <option
                value={value}
                selected={() => match.search().sortBy === value}
              >
                {value}
              </option>
            ))}
          </select>
        </label>
        <label class={styles.row}>
          Filter
          <input
            class={styles.input}
            placeholder="Search names..."
            value={() => match.search().filterBy}
            onInput={(event) =>
              match.setSearch(
                {
                  filterBy: (event.target as HTMLInputElement).value,
                  page: 1,
                },
                { replace: true },
              )
            }
          />
        </label>
        <ul aria-label="Users" class={styles.list}>
          <For each={shown} fallback={<li>No user matches.</li>}>
            {(user) => (
              <li>
                {/* Sort, filter and page are kept: the users route retains them. */}
                <Link
                  class={styles.link}
                  to={userRoute}
                  search={{ userId: user.id }}
                >
                  {user.name}
                </Link>
              </li>
            )}
          </For>
        </ul>
        <nav aria-label="Pages" class={styles.row}>
          <button
            class={styles.button}
            disabled={() => page() <= 1}
            onClick={() =>
              match.setSearch({ page: page() - 1 }, { resetScroll: false })
            }
          >
            Previous
          </button>
          <span role="status">{() => `Page ${page()} of ${pages()}`}</span>
          <button
            class={styles.button}
            disabled={() => page() >= pages()}
            onClick={() =>
              match.setSearch({ page: page() + 1 }, { resetScroll: false })
            }
          >
            Next
          </button>
        </nav>
      </div>
      <div>
        <Outlet />
      </div>
    </div>
  )
}

export const UsersIndex = () => (
  <p class={styles.muted}>
    Sort, filter and page are kept in the URL, and kept in every user link.
  </p>
)

export const UserPage = (match: Route.MatchHandle<typeof userRoute>) => (
  <article>
    <h4>{() => match.data().name}</h4>
    <p>{() => match.data().email}</p>
  </article>
)
