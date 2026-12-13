import { Effect, Schema } from "effect"
import { component, Show } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"

/**
 * A title that turns into its own editor. Click it to edit; Enter or leaving
 * the field commits, Escape abandons. The draft is this editor's own state
 * (undefined while not editing), so whatever the board does around it leaves
 * it alone.
 */
const editor = valueMachine({
  name: "editor",
  schema: Schema.UndefinedOr(Schema.String),
  initial: undefined,
  events: { Edit: { text: Schema.String }, Close: {} },
  on: { Edit: (_, { text }) => text, Close: () => undefined },
})

export const Editable = component(
  Effect.fnUntraced(function* (props: {
    readonly label: string
    readonly value: () => string
    readonly onCommit: (title: string) => void
  }) {
    const draft = yield* useMachine(editor, { tools: false })
    const commit = () => {
      const title = draft.value()?.trim()
      draft.send.Close()
      if (title && title !== props.value()) props.onCommit(title)
    }
    return (
      <Show
        when={() => draft.value() !== undefined}
        fallback={
          <button
            type="button"
            class="editable"
            onClick={() => draft.send.Edit({ text: props.value() })}
          >
            {props.value}
          </button>
        }
      >
        <input
          class="editable"
          aria-label={props.label}
          maxlength="120"
          value={() => draft.value() ?? ""}
          ref={(el) =>
            queueMicrotask(() => {
              el.focus()
              ;(el as HTMLInputElement).select()
            })
          }
          onInput={(e) =>
            draft.send.Edit({ text: (e.target as HTMLInputElement).value })
          }
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Enter") commit()
            else if (e.key === "Escape") draft.send.Close()
          }}
          onBlur={commit}
        />
      </Show>
    )
  }),
)

/** A one-field form that adds a row; the field is the browser's, read at submit. */
export const AddForm = (props: {
  readonly label: string
  readonly onAdd: (title: string) => void
}) => (
  <form
    class="add"
    onSubmit={(e) => {
      e.preventDefault()
      const form = e.currentTarget as HTMLFormElement
      const title = String(new FormData(form).get("title") ?? "").trim()
      if (!title) return
      props.onAdd(title)
      form.reset()
    }}
  >
    <input
      name="title"
      aria-label={props.label}
      placeholder={props.label}
      maxlength="120"
      autocomplete="off"
    />
  </form>
)
