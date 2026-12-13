import { NodeServices } from "@effect/platform-node"
import { Context, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { makeHandler, Template } from "./handler.ts"

/** The dev server's handler; the list is kept in files under `.data/`. */
const { handler } = makeHandler(
  KeyValueStore.layerFileSystem(".data").pipe(
    Layer.provide(NodeServices.layer),
    Layer.orDie,
  ),
)

/** Answers `request`; `template` is `index.html` as Vite transformed it. */
export const handle = (request: Request, template: string) =>
  handler(request, Context.make(Template, template))
