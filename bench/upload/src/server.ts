/// <reference types="@sigil/vite/template" />
import { Effect, Layer, Ref } from "effect"
import { HttpRouter } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { Live, renderDocument, serverFns } from "sigil/server"
import template from "virtual:sigil/template"
import {
  key,
  listUploads,
  pages,
  rootRoute,
  type Upload,
  uploadFile,
} from "./app.ts"

/** The handlers keep the uploads in memory; each file's bytes are read as text. */
const backend = Layer.unwrap(
  Effect.gen(function* () {
    const saved = yield* Ref.make<ReadonlyArray<typeof Upload.Type>>([])
    return serverFns(
      [
        listUploads.implement(() => Ref.get(saved)),
        uploadFile.implement(({ caption, file }) =>
          Effect.gen(function* () {
            const text = yield* Effect.promise(() => file.text())
            const upload = { caption, name: file.name, type: file.type, text }
            const reactivity = yield* Reactivity.Reactivity
            yield* reactivity.mutation(
              [key("uploads")],
              Ref.update(saved, (all) => [...all, upload]),
            )
            return upload
          }),
        ),
      ],
      { root: rootRoute, pages },
    )
  }),
).pipe(Layer.provideMerge(Live.layer()))

export default HttpRouter.add("GET", "/*", (request) =>
  renderDocument(request.url, { root: rootRoute, pages, template }),
).pipe(Layer.provideMerge(backend))
