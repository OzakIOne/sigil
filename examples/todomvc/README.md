# TodoMVC, ported from SolidStart

A port of SolidStart's `apps/fixtures/todomvc`: the full TodoMVC spec, server-rendered, with every write
stored on the server (files under `.data/`). `pnpm dev:todomvc` from the repo root.

| SolidStart                                     | here                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `query(async () => { "use server" … })`        | the route's `loader` (`TodoList`), `GET /api/todos` in the browser, the store on the server                    |
| `action(async (id) => { "use server" … })`, ×6 | one `Write` Schema union, `applyWrite` (pure, shared), `POST /api/todos` (JSON, single flight)                 |
| `<form action={addTodo}>` works without JS     | every control is a real form posting to `/api/todos/form`; with the script, a click is a machine event         |
| `useSubmissions(addTodo)` for pending rows     | the machine's `pending` writes, applied to the loader data (`match.project`): optimistic, dropped by `Refused` |
| `location.query.show`                          | a typed search param, `show: Route.withDefault(Filter, "all")`; each filter `Link` is active on its own        |
| `vite dev` / `vite start` (Nitro)              | `src/server/handler.ts` (an `HttpRouter`), mounted in Vite's dev server by the plugin in `vite.config.ts`      |

## Workarounds (what sigil lacks)

- **No server functions.** Each write is an `HttpRouter` route with a Schema on both sides and a hand-written
  client (`Todos.ts`).
- **No form actions.** No-JS forms post to a separate endpoint that decodes `application/x-www-form-urlencoded`
  into the same `Write`; the page renders hidden inputs for each write's fields, and `h.form` / `h.button` do
  not take `method`, `action`, `name` or `value`, so those go through untyped `element`.
- **No server adapter.** `vite build` builds the browser only; SSR runs in dev through `vite.config.ts`.
- **Hydration is manual.** The browser must `yield* router.settled` and hydrate
  `provideService(RouterView(), Router, router)`, the shape `renderPage` drew, or the page is drawn again.
