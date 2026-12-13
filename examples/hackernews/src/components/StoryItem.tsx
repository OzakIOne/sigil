import { Link } from "sigil/router"
import type { Story } from "../Hn.ts"
import { storyRoute, userRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * One row of a feed. A link to another site opens it; an Ask HN post (whose
 * `url` is `item?id=…`) and a job opening without a site open the thread.
 * The row's data does not change while it is shown, so it reads plain values.
 */
export function StoryItem(props: { readonly story: Story }) {
  const story = props.story
  const thread = (label: string) => (
    <Link to={storyRoute} params={{ id: story.id }}>
      {label}
    </Link>
  )
  return (
    <li class={styles.item}>
      <span class={styles.score}>{story.points ?? ""}</span>
      <span>
        {story.url !== undefined && story.domain !== undefined
          ? [
              <a href={story.url} target="_blank" rel="noreferrer">
                {story.title}
              </a>,
              <span class={styles.host}> ({story.domain})</span>,
            ]
          : thread(story.title)}
      </span>
      <br />
      <span class={styles.meta}>
        {story.type !== "job" && story.user !== null
          ? [
              "by ",
              <Link to={userRoute} params={{ id: story.user }}>
                {story.user}
              </Link>,
              ` ${story.time_ago} | `,
              thread(
                story.comments_count > 0
                  ? `${story.comments_count} comments`
                  : "discuss",
              ),
            ]
          : thread(story.time_ago)}
      </span>
      {story.type !== "link"
        ? [" ", <span class={styles.label}>{story.type}</span>]
        : null}
    </li>
  )
}
