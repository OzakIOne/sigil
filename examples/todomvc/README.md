# TodoMVC, ported from SolidStart

A port of SolidStart's `apps/fixtures/todomvc`: the full TodoMVC spec, server-rendered, with every write
stored on the server (files under `.data/`). `pnpm dev:todomvc` from the repo root; `pnpm build` then
`pnpm start` serves the production build with Node.

| SolidStart                                     | here                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `query(async () => { "use server" … })`        | `listTodos`, a server function (`src/api.ts`), the route's loader                                              |
| `action(async (id) => { "use server" … })`, ×6 | six server functions (`addTodo`, `toggleTodo`, …), handled on the store (`src/server/backend.ts`)              |
| `<form action={addTodo}>` works without JS     | `h.form({ ...toggleTodo.form(send) }, …)`: posts to the server function; with the script, a machine event      |
| `useSubmissions(addTodo)` for pending rows     | the machine's `pending` writes, applied to the loader data (`match.project`): optimistic, dropped by `Refused` |
| `location.query.show`                          | a typed search param, `show: Route.withDefault(Filter, "all")`; each filter `Link` is active on its own        |
| `vite dev` / `vite start` (Nitro)              | `sigil({ server: "./src/server.ts" })`: the entry renders pages and serves the functions, in dev and built     |

## Workarounds (what sigil lacks)

- **Two kinds of form field.** A form posts strings, so a boolean field is a Schema from `"true"` / `"false"`
  (`BooleanField` in `api.ts`); the same Schema encodes it over the wire.
- **One form per write.** A row has a toggle form and a remove form (laid out with `display: contents`), as a
  server function's form posts to that one function.
