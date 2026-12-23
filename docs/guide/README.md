# sigil guide

Short pages, one concept each. Every code block is copied from a test in [`snippets/`](snippets/), which
`pnpm test` runs and `pnpm check` compares with the page, so the examples cannot drift from the code. Words
follow the [glossary](../glossary.md).

1. [State](01-state.md): machines hold app state; `valueMachine`, `select`, `project`, and the
   read-only inputs
2. [Effects](02-effects.md): component bodies as Effects, services, queries, work in a state's `.task`
3. [Views](03-views.md): the `h` builder, typed children, component, Show, For, hot updates in `vite dev`
4. [Hosts](04-hosts.md): one view, any host
5. [Machines](05-machines.md): hand-written statecharts, state work, actors, handles, connect, bind
6. [Router](06-router.md): route tree, pages, params and search, beforeLoad, loader, Outlet
7. [Adapters](07-adapters.md): JSX, React, effect/ui, terminal
8. [Styling](08-styling.md): one typed design system, atomic CSS at build time, the same styles in a terminal and React Native
9. [Testing](09-testing.md): scenes, the app driven as a user drives it, at unit speed
10. [Ports](10-ports.md): the typed door to the outside world: a port's messages in and out, JS land and
    WebSockets, recording and time travel, flags
11. [Server](11-server.md): server rendering, server functions and forms that work without JavaScript, `start`
12. [Devtools](12-devtools.md): the in-page panel in `vite dev`: actors, event log, router, diagnostics, timeline
13. [Translations](13-i18n.md): typed catalogs in each locale, plurals with exact branches, the locale of a URL or a request
