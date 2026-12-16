import { Effect, Schema } from "effect"
import { h } from "sigil/dom"
import { ServerFn, ServerFnError } from "sigil/fn"
import { useMachine, valueMachine } from "sigil/machine"
import { For } from "sigil/render"
import { Route } from "sigil/router"

/** An upload server function and its page: a caption and a file, the uploads listed. */

export const key = Route.keys<{ readonly uploads: void }>()

export const Upload = Schema.Struct({
  caption: Schema.String,
  name: Schema.String,
  type: Schema.String,
  text: Schema.String,
})

export const listUploads = ServerFn.make("listUploads", {
  payload: {},
  success: Schema.Array(Upload),
})

export const uploadFile = ServerFn.make("uploadFile", {
  payload: { caption: Schema.NonEmptyString, file: Schema.File },
  success: Upload,
})

const uploader = valueMachine({
  name: "upload",
  task: {
    input: uploadFile.payload,
    success: Upload,
    error: ServerFnError,
    run: ({ input }) => uploadFile(input),
  },
})

export const rootRoute = Route.root()
const uploadsRoute = Route.make(rootRoute, {
  path: "/",
  loader: () => listUploads({}),
  schema: Schema.Array(Upload),
  reactivityKeys: () => [key("uploads")],
})

export const pages = [
  Route.page(uploadsRoute, (uploads) =>
    Effect.gen(function* () {
      const upload = yield* useMachine(uploader)
      return h.main(
        h.ul(
          For({
            each: uploads.data,
            children: (item) =>
              h.li(`${item.caption}: ${item.name} ${item.type} ${item.text}`),
          }),
        ),
        h.form(
          { ...uploadFile.form((input) => upload.run(input)) },
          h.input({ name: "caption", "aria-label": "Caption" }),
          h.input({ type: "file", name: "file", "aria-label": "File" }),
          h.button({ type: "submit" }, "Upload"),
        ),
      )
    }),
  ),
] as const
