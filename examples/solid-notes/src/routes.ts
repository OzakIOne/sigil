import { Effect, Schema } from "effect"
import { Route } from "sigil/router"
import { key, Notes } from "./Notes.ts"

/**
 * SolidStart's file routes, as a tree. The layout draws the sidebar: its
 * loader is the note list filtered by `?searchText=` (Solid's `rootLoad`),
 * and `searchText` is its loader dep, so typing reloads only the list. It is
 * a pathless route under the root because the root takes no `loaderDeps`.
 */
export const rootRoute = Route.root({
  meta: () => ({ title: "Solid Notes, in sigil" }),
})

export const layoutRoute = Route.make(rootRoute, {
  search: {
    searchText: Route.withDefault(Schema.String, ""),
  },
  loaderDeps: ({ search }) => ({ searchText: search.searchText }),
  loader: ({ deps }) => Notes.use((notes) => notes.list(deps.searchText)),
  reactivityKeys: () => [key("notes")],
})

/** `(home).tsx` */
export const homeRoute = Route.make(layoutRoute, { path: "/" })

/** `new.tsx` */
export const newRoute = Route.make(layoutRoute, {
  path: "new",
  meta: () => ({ title: "New note" }),
})

const loadNote = ({ params }: { readonly params: { readonly id: number } }) =>
  Notes.use((notes) => notes.get(params.id)).pipe(
    Effect.catchTag("NoteNotFound", () => Effect.fail(Route.notFound())),
  )

/** `notes/[id]/(preview).tsx` */
export const noteRoute = Route.make(layoutRoute, {
  path: "notes/:id",
  params: { id: Schema.NumberFromString },
  loader: loadNote,
  reactivityKeys: ({ params }) => [key("note", params.id)],
  meta: ({ data }) => (data === undefined ? {} : { title: data.title }),
})

/** `notes/[id]/edit.tsx` */
export const editRoute = Route.make(layoutRoute, {
  path: "notes/:id/edit",
  params: { id: Schema.NumberFromString },
  loader: loadNote,
  reactivityKeys: ({ params }) => [key("note", params.id)],
  meta: ({ data }) =>
    data === undefined ? {} : { title: `Editing ${data.title}` },
})

/** `[...404].tsx`: Solid renders `<Navigate href="/" />`; here a beforeLoad redirects. */
export const missingRoute = Route.make(layoutRoute, {
  path: "*",
  beforeLoad: () => Route.redirect(homeRoute),
})
