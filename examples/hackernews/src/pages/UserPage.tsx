import { DateTime } from "effect"
import type { Route } from "sigil/router"
import { fromHnHtml } from "../html.ts"
import { userRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/** `created` is in seconds; shown as a date, the same on the server and in the browser. */
const createdOn = (seconds: number) =>
  DateTime.formatIsoDateUtc(DateTime.makeUnsafe(seconds * 1000))

export default function UserPage(match: Route.MatchHandle<typeof userRoute>) {
  const user = match.data
  return (
    <div class={styles.view}>
      <div class={styles.user}>
        <h1>User : {() => user().id}</h1>
        <ul class={styles.userMeta}>
          <li>
            <span class={styles.userLabel}>Created:</span>{" "}
            {() => createdOn(user().created)}
          </li>
          <li>
            <span class={styles.userLabel}>Karma:</span> {() => user().karma}
          </li>
          {() => {
            const about = user().about
            return about === undefined || about === "" ? null : (
              <li class={styles.about}>{fromHnHtml(about)}</li>
            )
          }}
        </ul>
        <p class={styles.links}>
          <a
            href={`https://news.ycombinator.com/submitted?id=${match.params.id}`}
          >
            submissions
          </a>{" "}
          |{" "}
          <a
            href={`https://news.ycombinator.com/threads?id=${match.params.id}`}
          >
            comments
          </a>
        </p>
      </div>
    </div>
  )
}
