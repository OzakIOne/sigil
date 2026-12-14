# Porting TanStack Router's kitchen-sink: friction

What was awkward, missing or surprising when porting
`TanStack-router/examples/solid/kitchen-sink` (plus the deferred-data, navigation-blocking,
scroll-restoration, authenticated-routes and search-validator examples), with the local workaround
and the framework change that would remove it.

## Now in sigil (workarounds removed)

- `useBlocker` → `Router.block((to) => …)` in the invoice page: the editor's `Leaving` state is the question,
  Back included (the left entry is pushed back on Stay). Was a capture `click` listener on `document` that
  missed Back.
- `defer()` + `<Await>` → the invoice route's `defer: ({ params }) => ({ activity })`, started beside the
  loader (2 s from the click, not 300 ms + 2 s). Was a `Query` read
  by the page, which started only after the page mounted.
- `<MatchRoute pending>` → the invoice row compares `router.pendingLocation()` with its href.
- `activeOptions={{ exact }}` → `<Link exact>` on "Summary".
- `<Link search={(old) => …}>` → the notes toggle is a plain `Link` with a `search` function; no region, no
  hand-built `<a>`.
- `retainSearchParams([...])` → `retain: ["sortBy", "filterBy", "page"]` on the users route: each user link
  sets only `userId` (was a `search` function spreading the current search in every link). `stripSearchParams`
  is `Route.withDefault`: a value equal to its default is left out of every URL.
- `resetScroll={false}` → on the notes toggle and the users pager (`setSearch(…, { resetScroll: false })`);
  element scroll restoration → the long page's box has a `data-scroll-restoration-id`, restored on Back with
  the window (was not ported).
- `location` in `beforeLoad` → the guard redirects to login with `location.href`; the login task reads it
  back with `router.parse` (a URL that is not a page of the app goes home).
- Search defaults → `Route.withDefault(schema, value)` (was a local `optionalDefault` helper).
- Scene steps: the preload test uses `scene.hover`; the pending spinner and pending row are checked with
  `{ until: "pending" }` (was a `MutationObserver` and a hand-dispatched `mouseenter`).
- `effect-machine` → `sigil/machine`; the auth service runs its machine with `Actor.make`.

## Missing in sigil

| TanStack                                      | Workaround here                                                  | Framework change                                                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `resetScroll={false}`, element scroll restore | Not ported. Window scroll restoration works (checked in Chrome). | `Link` `resetScroll`, `data-scroll-restoration-id`.                                                                                    |
| Route masks                                   | Not ported.                                                      | None: a mask keeps a second location in `history.state` that the server never sees ([design.md](../../docs/design.md#no-route-masks)). |
| `defaultPendingMs` changed at runtime         | Not ported (the sandbox panel only has the loader delay).        | Read router defaults from an accessor.                                                                                                 |

## Surprises

- **Waiting for a machine's answer is hand-written.** The blocker sends `Leave` and must wait until the editor
  leaves `Leaving`: a `watch` inside `Effect.callback` (`answer` in `InvoicePage.tsx`), copied from the
  framework's own test. A `handle.until((state) => …)` Effect would remove it.
- **A loader dep remounts the page.** A loader dep is part of the match id, and a new id is a new match,
  so the whole layout (with its filter field) is rebuilt: typing in a field bound to a loader dep loses focus
  at every key. Only `sortBy` is a loader dep; filter and page are applied in the view. TanStack keeps the
  component and swaps the data.
- **`<select value>` after a remount**: `value` is set before the options exist. With `selected` on each option, Chrome
  shows the right value; in happy-dom the select shows a wrong option after a remount, with or without
  `selected` on each option. The test checks the sorted list instead of the select.
- **`invalidate` does not rebuild a page.** The login page first read `auth.username()` once in its body;
  after logout + `router.invalidate` the match is kept, so the page stayed "Logged in". Fixed by making the
  login route's `beforeLoad` return `{ username }` and reading `match.context()`.
- **Scenes do not wait for deferred data.** The deferred test moves the clock with `scene.advance`.
- **Delay settings outside the app.** The Api is a service, not a machine; the panel's machine pushes its
  value to it through a `watch`.
- **`role("status", { name })`** is computed from `aria-label`, not text; tests use `text(...)`.
