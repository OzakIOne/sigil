# Solid Notes, ported from SolidStart

A port of SolidStart's `apps/fixtures/notes` (itself from React's server components demo): a searchable
sidebar, a Markdown preview, and an editor whose save and delete end in a redirect. `pnpm dev:solid-notes`
from the repo root.

What it adds over `examples/notes`: an editor with a live preview, writes that end in a navigation, a search
that lives in a layout's URL, and loader data read as a projection (`match.project()`) so a renamed note
updates (and flashes) in place. The notes live in the browser (localStorage, shared between tabs); the server side of a port is
shown in `examples/todomvc`.

| SolidStart                                                | here                                                                                               |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `getNotes`, `getNote`, `getNotePreview` (`query`, server) | the `Notes` service; the layout's and the notes' `loader`s                                         |
| `saveNote`, `deleteNote` (`action`, `return redirect(…)`) | the editor machine's `Saving` / `Deleting` tasks: write, then `router.navigate(route, { params })` |
| `createSignal` title and body, `useSubmission(saveNote)`  | the editor machine's draft; "pending" is `matches("Saving")`                                       |
| `createAsyncStore(() => getNotes(text))`                  | the layout loader, read with `match.project()`                                                     |
| `useSearchParams` / `setParams`                           | the layout's `searchText` (a `loaderDeps`), changed with `match.setSearch`                         |
| `innerHTML={marked(body)}`                                | `Markdown`: a `ref` and a `watch` that set `innerHTML`                                             |
| `[...404].tsx` with `<Navigate href="/" />`               | a `*` route whose `beforeLoad` is `Route.redirect(homeRoute)`                                      |
| `isActive()` from `useLocation()`, inline styles          | `Link`'s own `data-status="active"`, in CSS                                                        |

## Workarounds (what sigil lacks)

- **No `innerHTML` prop**: a `ref` plus a `watch`.
- **The root takes no `loaderDeps`**: the sidebar's loader is on a pathless layout route under it.
