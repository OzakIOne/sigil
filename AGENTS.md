# Changing sigil

- Read `node_modules/effect/AGENTS.md` before writing Effect code, and `docs/design.md` before changing the
  framework.
- Run commands through the flake: `nix develop -c pnpm …`. `pnpm check` and `pnpm test` must pass.
- Machines are the only writers of app state: an event, sent with the handle's sender (`handle.send.Save()`),
  changes it through a transition; views read it with `handle.select` / `handle.project` (a value machine's
  handle also has `value`). The signal graph is the synchronous engine behind them, not an app API.
  There are two ways to write a machine: `valueMachine` for one value (its events, and optionally the work
  that submits it, `task`), and `Machine.make` when states carry different data (a dialog, a wizard, a
  connection that retries); both from `sigil/machine`, each with a `name`. A component runs one with
  `useMachine`, a service with `Actor.make` in its Layer: the same actor and handle either way.
- Effect runs async work. Work the user causes is a machine state's `.task` (the same work per item of a list the
  state holds: `.each`); other fibers started from the UI
  are tied to a component (`query.use`, `Effect.forkScoped`) or a state Scope, never left running.
- Component behaviour goes in a machine with `connect` in `packages/kit`; markup only spreads its parts with
  `bind`.
- A bug fix comes with a regression test. Router and kit behaviour is tested through the DOM (happy-dom).
- Visual changes: run `pnpm dev` and check the page in a browser.
- Use the words in `docs/glossary.md`, in code and docs. A new concept gets a glossary row.
- Guide code blocks are copied from `docs/guide/snippets/*.test.ts` and labelled with that path; change the
  snippet test first, then copy it. `pnpm check` fails when they differ.

## Testing

- What a user does is tested with a **scene** (`sigil/test`, guide page `docs/guide/09-testing.md`):
  `Scene.make(view, { url, layers })` under `it.effect`, elements found by `role` / `label` / `text`, steps
  (`click`, `type`, `press`, `select`, `navigate`) and `scene.expect(...)` assertions. Steps settle on their own:
  never sleep or poll in a scene test; move time with `scene.advance`. A failure the test expects goes through
  `scene.expectFailure`.
- Lower levels: a machine with `simulate`, a handle with `Actor.make` in `Effect.scoped`, a view with
  `renderTree`. Browser behaviour (focus rings, layout, real events) is checked in Chrome with Playwright
  (`bench/*.ts`).

## Proofs

`forbidden/` holds code that must not compile: one mistake per file, with a first-line comment naming the
mistake and its diagnostic code or rule (`forbidden/notes.ts` holds what they share and compiles).
`node scripts/proofs.ts` (part of `pnpm check`) type-checks the folder once with the repo's tsc and the Effect
language service, and fails when a file compiles, or fails with other errors than the code, message and line
listed for it in the script. A new type-level guarantee gets a file there and an entry in the script; the root
`tsc --noEmit` does not include the folder.
