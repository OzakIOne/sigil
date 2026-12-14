import { Effect } from "effect"
import { AsyncResult } from "effect/reactivity"
import { For } from "sigil/render"
import { type MachineHandle, useMachine } from "sigil/machine"
import { Link, type Route, Router } from "sigil/router"
import { untrack, watch } from "sigil/signal"
import { dirty, editor, type EditorEvent, type EditorState } from "../editor.ts"
import { invoiceRoute } from "../routes.tsx"
import { styles } from "../styles.ts"

/** Waits until the editor has left `Leaving`: whether the user chose to stay. */
const answer = (form: MachineHandle<EditorState, typeof EditorEvent.Type>) =>
  Effect.callback<boolean>((resume) => {
    let stop = () => {}
    stop = watch(() => {
      const tag = form.state()._tag
      if (tag === "Leaving") return
      resume(Effect.succeed(tag !== "Left"))
      queueMicrotask(() => stop())
    })
    return Effect.sync(() => stop())
  })

/**
 * Closing the tab with unsaved changes: the browser asks (the router's blocker
 * covers the app's own navigations). The server render has no window.
 */
const blockUnload = (isDirty: () => boolean) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      if (typeof window === "undefined") return () => {}
      const onUnload = (event: BeforeUnloadEvent) => {
        if (untrack(isDirty)) event.preventDefault()
      }
      window.addEventListener("beforeunload", onUnload)
      return () => window.removeEventListener("beforeunload", onUnload)
    }),
    (remove) => Effect.sync(remove),
  )

export default Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof invoiceRoute>,
) {
  const router = yield* Router
  // The draft starts from the loaded invoice; a new invoice id is a new match, so a new page and draft.
  const form = yield* useMachine(editor, { input: untrack(match.data).invoice })
  const title = form.select((state) => state.title)
  const body = form.select((state) => state.body)
  const outcome = form.select((state) =>
    state._tag === "Editing" ? state.outcome : "none",
  )
  const isDirty = form.select(dirty)
  // Leaving this invoice with unsaved changes (a link, Back, `navigate`) asks
  // first: the editor goes to `Leaving` and the user answers there. Notes
  // only change the search, so they are not asked about.
  const here = invoiceRoute.href({ params: match.params })
  yield* Router.block((to) =>
    to.pathname !== here && untrack(isDirty)
      ? Effect.andThen(
          Effect.sync(() => form.send.Leave()),
          answer(form),
        )
      : Effect.succeed(false),
  )
  yield* blockUnload(isDirty)
  // The slow part, shown after the rest of the page (TanStack's deferred data).
  const events = () => match.data().activity()
  const saving = () => form.matches("Saving")
  return (
    <form
      aria-label="Invoice"
      onSubmit={(event) => {
        event.preventDefault()
        form.send.Save()
      }}
    >
      <h3>{() => `Invoice #${match.data().invoice.id}`}</h3>
      <p>
        <input
          class={styles.input}
          aria-label="Title"
          value={title}
          disabled={saving}
          onInput={(event) =>
            form.send.Title({ title: (event.target as HTMLInputElement).value })
          }
        />
      </p>
      <p>
        <textarea
          class={styles.input}
          aria-label="Body"
          rows={5}
          value={body}
          disabled={saving}
          onInput={(event) =>
            form.send.Body({
              body: (event.target as HTMLTextAreaElement).value,
            })
          }
        />
      </p>
      <p class={styles.row}>
        <button class={styles.button} disabled={saving}>
          {() => (saving() ? "Saving…" : "Save")}
        </button>
        {() =>
          isDirty() ? <span class={styles.muted}>Unsaved changes</span> : null
        }
        {() =>
          outcome() === "saved" ? (
            <span role="status" class={styles.ok}>
              Saved!
            </span>
          ) : outcome() === "failed" ? (
            <span role="alert" class={styles.error}>
              Failed to save.
            </span>
          ) : null
        }
      </p>
      {() =>
        form.matches("Leaving") ? (
          <div
            role="alertdialog"
            aria-label="Unsaved changes"
            class={styles.panel}
          >
            <p>You have unsaved changes. Leave anyway?</p>
            <button
              type="button"
              class={styles.button}
              onClick={() => form.send.Discard()}
            >
              Leave
            </button>{" "}
            <button
              type="button"
              class={styles.button}
              onClick={() => form.send.Stay()}
            >
              Stay
            </button>
          </div>
        ) : null
      }
      <section aria-label="Notes">
        <Link
          class={styles.link}
          to={invoiceRoute}
          params={match.params}
          search={(search) => ({ ...search, showNotes: !search.showNotes })}
          // Opening the notes keeps the page where it is.
          resetScroll={false}
        >
          {() => (match.search().showNotes ? "Close notes" : "Show notes")}
        </Link>
        {() =>
          match.search().showNotes ? (
            <div>
              <textarea
                class={styles.input}
                aria-label="Notes"
                rows={3}
                placeholder="Write some notes here..."
                value={untrack(() => match.search().notes)}
                onInput={(event) =>
                  match.setSearch(
                    { notes: (event.target as HTMLTextAreaElement).value },
                    { replace: true },
                  )
                }
              />
              <p class={styles.muted}>
                Notes are stored in the URL. Try copying it into a new tab!
              </p>
            </div>
          ) : null
        }
      </section>
      <section aria-label="Activity" class={styles.panel}>
        <h4>Activity</h4>
        {() =>
          AsyncResult.match(events(), {
            onInitial: () => <p class={styles.muted}>Loading activity…</p>,
            onFailure: () => <p role="alert">Could not load the activity.</p>,
            onSuccess: ({ value }) => (
              <ul class={styles.list}>
                <For each={() => value}>{(entry) => <li>{entry.text}</li>}</For>
              </ul>
            ),
          })
        }
      </section>
      <p class={styles.muted}>
        <Link class={styles.link} to={invoiceRoute} params={{ invoiceId: 1 }}>
          First invoice
        </Link>{" "}
        {() => (router.pending() ? "(loading…)" : "")}
      </p>
    </form>
  )
})
