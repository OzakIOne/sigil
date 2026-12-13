import { Effect, Schema } from "effect"
import { component } from "sigil/dom"
import { useMachine, valueMachine } from "sigil/machine"
import { Link } from "sigil/router"
import type { Comment } from "../Hn.ts"
import { fromHnHtml } from "../html.ts"
import { userRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/**
 * Whether a comment's replies are shown. SolidStart keeps it in a signal in
 * its `Toggle` component; Solid 2's clone uses a native `<details>`. Here it
 * is one machine per comment with replies: opened by default, `Toggle` flips it.
 */
export const replies = valueMachine({
  name: "replies",
  schema: Schema.Boolean,
  initial: true,
  events: { Toggle: {} },
  on: { Toggle: (open) => !open },
})

/** Every reply below a comment, at any depth. */
const countReplies = (comments: ReadonlyArray<Comment>): number =>
  comments.reduce((sum, reply) => sum + 1 + countReplies(reply.comments), 0)

/** A comment, then its replies (collapsible), recursively. */
export function CommentItem(props: { readonly comment: Comment }) {
  const comment = props.comment
  return (
    <li class={styles.comment}>
      <div class={styles.by}>
        {comment.user === undefined ? (
          "[deleted]"
        ) : (
          <Link to={userRoute} params={{ id: comment.user }}>
            {comment.user}
          </Link>
        )}{" "}
        {comment.time_ago}
      </div>
      <div class={styles.text}>{fromHnHtml(comment.content)}</div>
      {comment.comments.length > 0 ? (
        <Replies by={comment.user ?? "[deleted]"} comments={comment.comments} />
      ) : null}
    </li>
  )
}

/** A body that is an Effect (it starts a machine) is a JSX tag once wrapped by `component`. */
const Replies = component(function Replies(props: {
  readonly by: string
  readonly comments: ReadonlyArray<Comment>
}) {
  return Effect.gen(function* () {
    const toggle = yield* useMachine(replies)
    const open = toggle.value
    const hidden = countReplies(props.comments)
    return (
      <div>
        <div class={() => (open() ? styles.toggleOpen : styles.toggleClosed)}>
          <button
            class={styles.toggleButton}
            aria-expanded={() => String(open())}
            aria-label={() =>
              `${open() ? "Collapse" : "Expand"} the replies to ${props.by}`
            }
            onClick={() => toggle.send.Toggle()}
          >
            {() =>
              open()
                ? "[-]"
                : `[+] ${hidden} ${hidden === 1 ? "reply" : "replies"} collapsed`
            }
          </button>
        </div>
        <ul class={styles.nested} hidden={() => !open()}>
          {props.comments.map((reply) => (
            <CommentItem comment={reply} />
          ))}
        </ul>
      </div>
    )
  })
})
