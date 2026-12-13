import type {
  Connect,
  Plugin,
  PreviewServer,
  RunnableDevEnvironment,
  ViteDevServer,
} from "vite"

/**
 * The `server` option of `sigil()`: the app's server entry answers page
 * requests (and server functions) in `vite dev` and `vite preview`, and
 * `vite build` builds it with the client.
 *
 * The server entry's `export default` is a Layer of `HttpRouter` routes (its
 * services provided), such as a `GET /*` that answers with `renderDocument`
 * and `serverFns(...)`. `virtual:sigil/template` is the app's `index.html`
 * with Vite's asset tags: the dev one in `vite dev`, the built one after a
 * build.
 *
 * - `vite dev`: Vite answers modules and assets first; every other request
 *   goes to the entry, loaded again after an edit.
 * - `vite build`: the client in `dist/client`, then the server in
 *   `dist/server`: `index.js` serves the app with Node (`node
 *   dist/server/index.js`, on `PORT`, 3000 by default): the files of
 *   `dist/client`, then the entry's routes. `handler.js` exports the same
 *   app as `app` (a Layer of routes) and `listener` (a Node request listener).
 * - `vite preview`: every request goes to the built `listener`.
 */

// The plugin runs in Node; it reads files without an import of Node built-ins.
const fs = process.getBuiltinModule("node:fs/promises")
const path = process.getBuiltinModule("node:path")
const url = process.getBuiltinModule("node:url")

const templateId = "virtual:sigil/template"
const handlerId = "virtual:sigil/handler"
const mainId = "virtual:sigil/main"

type IncomingMessage = Connect.IncomingMessage
type ServerResponse = Parameters<Connect.NextHandleFunction>[1]
type Listener = (request: IncomingMessage, response: ServerResponse) => void

/** What the handler module exports. */
interface HandlerModule {
  /** The app as a Node request listener. */
  readonly listener: Listener
  readonly dispose: () => Promise<void>
}

/**
 * The handler module: the entry's routes as a Node request listener (Effect's
 * `NodeHttpServer.makeHandler`) and `app`, the Layer `index.js` serves; built,
 * the client's files come first.
 */
const handlerSource = (entry: string, built: boolean): string =>
  [
    `import entry from ${JSON.stringify(entry)}`,
    `import { Context, Effect, Exit, Layer, Scope } from "effect"`,
    `import { HttpMiddleware, HttpRouter, HttpStaticServer } from "effect/http"`,
    `import { NodeHttpServer } from "@effect/platform-node"`,
    ...(built
      ? [
          `import { fileURLToPath } from "node:url"`,
          // A request for a file of the client build gets it; the others go to the entry's routes.
          `const files = HttpRouter.middleware(`,
          `  Effect.map(`,
          `    HttpStaticServer.make({ root: fileURLToPath(new URL("../client", import.meta.url)), index: undefined }),`,
          `    (files) => (app) => Effect.catchIf(files, (error) => error.reason?._tag === "RouteNotFound", () => app),`,
          `  ),`,
          `  { global: true },`,
          `)`,
          `export const app = Layer.merge(entry, files)`,
        ]
      : [`export const app = entry`]),
    `const scope = Scope.makeUnsafe()`,
    // The entry's services are the handlers' services, as with `HttpRouter.serve`.
    `export const listener = await Effect.runPromise(`,
    `  Effect.gen(function* () {`,
    `    const services = yield* Layer.buildWithScope(Layer.provideMerge(app, HttpRouter.layer), scope)`,
    `    const httpEffect = Effect.provide(Context.get(services, HttpRouter.HttpRouter).asHttpEffect(), services)`,
    `    return yield* NodeHttpServer.makeHandler(httpEffect, { scope, middleware: HttpMiddleware.logger })`,
    `  }).pipe(Effect.provide(NodeHttpServer.layerHttpServices)),`,
    `)`,
    `export const dispose = () => Effect.runPromise(Scope.close(scope, Exit.void))`,
  ].join("\n")

/** `node dist/server/index.js`: the app on a Node HTTP server. */
const mainSource = [
  `import { NodeHttpServer, NodeRuntime } from "@effect/platform-node"`,
  `import { Layer } from "effect"`,
  `import { HttpRouter } from "effect/http"`,
  `import { createServer } from "node:http"`,
  `import { app } from ${JSON.stringify(handlerId)}`,
  `const port = Number(process.env.PORT ?? 3000)`,
  `HttpRouter.serve(app).pipe(`,
  `  Layer.provide(NodeHttpServer.layer(createServer, { port })),`,
  `  Layer.launch,`,
  `  NodeRuntime.runMain,`,
  `)`,
].join("\n")

/** Answers with the module's listener, or passes a module that failed to load to Vite. */
const answer =
  (load: () => Promise<HandlerModule>) =>
  (
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: unknown) => void,
  ) => {
    load().then(
      (module) => module.listener(request, response),
      (error: unknown) => next(error),
    )
  }

export const serverPlugin = (entry: string): Plugin => {
  let root = process.cwd()
  let dev: ViteDevServer | undefined
  // `index.html` in dev, the client build's after it.
  let templateFile = ""
  let built = false
  // The app's `build.outDir` (`dist` by default) holds `client/` and `server/`.
  let outDir = "dist"
  return {
    name: "sigil:server",
    sharedDuringBuild: true,
    config: (config, { isPreview }) => {
      outDir = config.build?.outDir ?? "dist"
      return {
        // In dev, page requests that Vite does not answer reach the entry.
        appType: isPreview ? "mpa" : "custom",
        builder: {},
        environments: {
          client: { build: { outDir: path.join(outDir, "client") } },
          ssr: {
            build: {
              outDir: path.join(outDir, "server"),
              copyPublicDir: false,
              rolldownOptions: {
                input: { index: mainId, handler: handlerId },
                // Next to the entries: the handler finds `../client` from its own URL.
                output: { chunkFileNames: "[name]-[hash].js" },
              },
            },
          },
        },
      }
    },
    configResolved: (config) => {
      root = config.root
      templateFile = path.join(root, "index.html")
    },
    resolveId: (source) =>
      source === templateId || source === handlerId || source === mainId
        ? `\0${source}`
        : undefined,
    load(id) {
      if (id === `\0${templateId}`) {
        const server = dev
        if (server !== undefined) this.addWatchFile(templateFile)
        return fs
          .readFile(templateFile, "utf8")
          .then((html) =>
            server === undefined ? html : server.transformIndexHtml("/", html),
          )
          .then((html) => `export default ${JSON.stringify(html)}`)
      }
      if (id === `\0${handlerId}`)
        return handlerSource(path.resolve(root, entry), built)
      if (id === `\0${mainId}`) return mainSource
      return undefined
    },
    configureServer(server) {
      dev = server
      const ssr = server.environments.ssr as RunnableDevEnvironment
      let current: HandlerModule | undefined
      const load = () =>
        ssr.runner.import<HandlerModule>(handlerId).then((module) => {
          // A new module: an edit evaluated the entry again.
          if (module !== current) {
            void current?.dispose()
            current = module
          }
          return module
        })
      server.httpServer?.once("close", () => void current?.dispose())
      // Returned, so it runs after Vite's own middlewares.
      return () => {
        server.middlewares.use(answer(load))
      }
    },
    configurePreviewServer(server: PreviewServer) {
      const file = path.resolve(root, outDir, "server/handler.js")
      const module = import(
        url.pathToFileURL(file).href
      ) as Promise<HandlerModule>
      server.middlewares.use(answer(() => module))
    },
    buildApp(builder) {
      const { client, ssr } = builder.environments
      return builder.build(client!).then(() => {
        templateFile = path.join(
          path.resolve(root, client!.config.build.outDir),
          "index.html",
        )
        built = true
        return builder.build(ssr!).then(() => {})
      })
    },
  }
}
