import { Link, type Route } from "sigil/router"
import { CommentItem } from "../components/Comment.tsx"
import { fromHnHtml } from "../html.ts"
import { storyRoute, userRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/** A story and its thread. Loaded before it renders, so `data()` is always there. */
export default function StoryPage(match: Route.MatchHandle<typeof storyRoute>) {
  const story = match.data
  return (
    <div class={styles.view}>
      <div class={styles.storyHeader}>
        {() => {
          const { url, domain, title } = story()
          return url !== undefined && domain !== undefined ? (
            <a href={url} target="_blank" rel="noreferrer">
              <h1>{title}</h1>
            </a>
          ) : (
            <h1>{title}</h1>
          )
        }}
        {() =>
          story().domain === undefined ? null : (
            <span class={styles.host}>({story().domain})</span>
          )
        }
        <p class={styles.storyMeta}>
          {() => {
            const { points, user, time_ago } = story()
            return [
              points === null ? "" : `${points} points | `,
              user === null
                ? ""
                : [
                    "by ",
                    <Link to={userRoute} params={{ id: user }}>
                      {user}
                    </Link>,
                    " ",
                  ],
              time_ago,
            ]
          }}
        </p>
        {() => {
          const content = story().content
          return content === undefined || content === "" ? null : (
            <div class={styles.storyText}>{fromHnHtml(content)}</div>
          )
        }}
      </div>
      <div class={styles.comments}>
        <p class={styles.commentsHeader}>
          {() =>
            story().comments_count > 0
              ? `${story().comments_count} comments`
              : "No comments yet."
          }
        </p>
        <ul class={styles.children} aria-label="Comments">
          {() =>
            story().comments.map((comment) => <CommentItem comment={comment} />)
          }
        </ul>
      </div>
    </div>
  )
}
