import { Effect, Layer, ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/http"
import { Reactivity } from "effect/reactivity"
import { renderPage, stateScript } from "sigil/server"
import { pages } from "./app.tsx"
import { HackerNews } from "./Hn.ts"
import { rootRoute } from "./routes.tsx"
import indexHtml from "../index.html?raw"

/**
 * The server render: the router runs the request's navigation (loaders
 * included) as the browser would, the page is drawn to HTML, and the
 * loaders' data goes in the page for the browser to start from. The Vite
 * dev server calls it for every page request (`vite.config.ts`).
 */

export const ServerLive = Layer.mergeAll(
  HackerNews.layer.pipe(Layer.provide(FetchHttpClient.layer)),
  Reactivity.layer,
)

const runtime = ManagedRuntime.make(ServerLive)

/** The page around the app, with its `<!--app-->`, `<!--state-->` and `<!--title-->` holes. */
export const template: string = indexHtml

export interface Response {
  readonly status: number
  readonly location?: string
  readonly html: string
}

/** The page at `href` as HTML around `template`'s `<!--app-->`, `<!--state-->` and `<!--title-->`. */
export const renderDocument = (href: string, template: string) =>
  Effect.map(renderPage(href, { root: rootRoute, pages }), (page): Response =>
    page.status === 302 && page.location !== undefined
      ? { status: 302, location: page.location, html: "" }
      : {
          status: page.status,
          html: template
            .replace("<!--app-->", page.html)
            .replace("<!--state-->", stateScript(page.state))
            .replace(
              /<!--title-->[^<]*/,
              escapeText(page.title ?? "Hacker News"),
            ),
        },
  )

const escapeText = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** For the dev server: runs outside Effect, with the live HN API. */
export const handle = (href: string, template: string): Promise<Response> =>
  runtime.runPromise(renderDocument(href, template))
