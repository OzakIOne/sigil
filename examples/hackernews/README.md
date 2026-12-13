# Hacker News in sigil

A Hacker News client: the five feeds with pagination, a story with its nested, collapsible thread, and user
pages. The server renders each page with its data, the browser hydrates it, and every navigation after that is
a SPA navigation whose data loads before the page renders (on hover, ahead of the click).

```sh
pnpm dev:hn          # from the repo root, or `pnpm dev` here; server-rendered in dev
pnpm build && pnpm start   # here: the production build, served by Node
pnpm vitest run examples/hackernews
```

Ported from two Solid clones of the same app, taking what fits sigil from each:

- [SolidStart's `apps/fixtures/hackernews`](https://github.com/solidjs/solid-start/tree/main/apps/fixtures/hackernews):
  the API module (node-hnapi for stories and threads, Firebase for users), the feed / story / user routes with
  `preload` + `query`, the `Toggle` that collapses replies, and the markup and CSS of the Vue HN clone.
- [Solid 2's `examples/hackernews` and `examples/hackernews-spa`](https://github.com/solidjs/solid/tree/main/examples):
  one route table for both feeds and pages (`/:type?` filtered to the five feeds, `?page` through a search
  schema), intent preloading on links, the current page kept while the next loads, SSR then hydration with no
  request at boot (the SPA twin), and links that only open the thread when a story has no site.

## How it maps

| Source                                        | Here                                                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `lib/api.ts` / `server/hn.ts` (`fetch`)       | [`Hn.ts`](src/Hn.ts): the `HackerNews` service over Effect's `HttpClient`, Schemas, typed errors         |
| `query(fn, "story")` + route `preload`        | a route `loader` ([`routes.tsx`](src/routes.tsx)); the router preloads it on hover and caches it         |
| `createAsync` + `<Suspense>` / `<Loading>`    | loaders run before the page renders; `pendingComponent` after 1 s, a progress bar meanwhile              |
| `/:type?` + `matchFilters`                    | `/:feed?`, `Route.withDefault(Feed, "top")`: one route and one page for the five feeds                   |
| `+location.query.page \|\| 1`                 | `search: { page }`, `Route.withDefault` of a positive `Int`; `loaderDeps` reloads on it                  |
| `Toggle` (`createSignal`) / `<details>`       | the `replies` value machine in [`Comment.tsx`](src/components/Comment.tsx)                               |
| `innerHTML={comment.content}`                 | the same `innerHTML` prop: set by the browser, printed as is by the server, adopted by hydration         |
| `entry-server.tsx` / the turnkey `ssr` plugin | [`server.ts`](src/server.ts) (`renderDocument`), served by `sigil({ server })` in dev, preview and build |
| `entry-client.tsx`                            | [`main.tsx`](src/main.tsx): `start(el)` hydrates the page the server drew                                |
| `app.css`                                     | [`design.ts`](src/design.ts) (an HN preset for `@sigil/style`) and [`styles.ts`](src/styles.ts)          |

Raw HTML is HN's own, which the API sanitizes (both sources trust it the same way); nothing else reaches
`innerHTML`.

Friction: in the page, `match.params.feed` is typed `Feed | undefined` although the router always decodes the
default (`params={match.params}` passes it on to a `Link` unchanged).

Not ported: the service worker and web manifest of the SolidStart fixture, and Solid 2's server components
(sigil has none; this is the SPA twin's architecture).

## Tests

[`test/app.test.tsx`](test/app.test.tsx) drives the app in scenes on [`fixtures.ts`](src/fixtures.ts), an
`HttpClient` that answers the API's URLs with fixed JSON after a fixed latency, so the service, its Schemas, the
loaders and the pages all run, without the network: feeds and pagination, the nav, a thread that collapses, an
Ask HN post, a user, not found pages, a failing feed and its retry, preloading on hover (one request), and the
pending UI of a slow thread. [`test/ssr.test.tsx`](test/ssr.test.tsx) renders on the server (`Scene.renderPage`), then starts the
browser on that HTML: same nodes (the comments' HTML included), no request, no diagnostic, handlers attached,
then a SPA navigation.
