import { For } from "sigil/render"
import { Link, type Route } from "sigil/router"
import { StoryItem } from "../components/StoryItem.tsx"
import { feedRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/** HN's feeds are 30 stories a page; a shorter one is the last. */
const pageSize = 29

/** A feed page: its stories and the prev / more links. */
export function FeedPage(match: Route.MatchHandle<typeof feedRoute>) {
  const page = () => match.search().page
  const stories = match.project()
  const pageLink = (to: number, label: string) => (
    <Link
      class={styles.pageLink}
      to={feedRoute}
      params={match.params}
      search={{ page: to }}
    >
      {label}
    </Link>
  )
  return (
    <div class={styles.view}>
      <nav class={styles.listNav} aria-label="Pages">
        {() =>
          page() > 1 ? (
            pageLink(page() - 1, "< prev")
          ) : (
            <span class={styles.disabled} aria-disabled="true">
              {"< prev"}
            </span>
          )
        }
        <span>page {page}</span>
        {() =>
          stories().length >= pageSize ? (
            pageLink(page() + 1, "more >")
          ) : (
            <span class={styles.disabled} aria-disabled="true">
              {"more >"}
            </span>
          )
        }
      </nav>
      <ul class={styles.list}>
        <For each={stories}>{(story) => <StoryItem story={story} />}</For>
      </ul>
    </div>
  )
}
