# Changing sigil

- Read `node_modules/effect/AGENTS.md` before writing Effect code, and `docs/design.md` before changing the
  framework.
- Run commands through the flake: `nix develop -c pnpm …`. `pnpm check` and `pnpm test` must pass.
- The signal graph is synchronous; Effect runs async work. Fibers started from the UI are tied to an owner
  (`fork`, `resource`, `action`) or to a machine state Scope, never left running.
- Component behaviour goes in a machine with `connect` in `packages/kit`; markup only spreads its parts with
  `bind`.
- A bug fix comes with a regression test. Router and kit behaviour is tested through the DOM (happy-dom).
- Visual changes: run `pnpm dev` and check the page in a browser.
- Use the words in `docs/glossary.md`, in code and docs. A new concept gets a glossary row; a renamed one
  goes to its "Retired words" table and `scripts/check-docs.mjs`.
- Guide code blocks are copied from `docs/guide/snippets/*.test.ts` and labelled with that path; change the
  snippet test first, then copy it. `pnpm check` fails when they differ.

## Proofs

`forbidden/` holds code that must not compile: one mistake per file, with a first-line comment naming the
mistake and its diagnostic code or rule (`forbidden/notes.ts` holds what they share and compiles).
`node scripts/proofs.ts` (part of `pnpm check`) type-checks the folder once with the repo's tsc and the Effect
language service, and fails when a file compiles, or fails with other errors than the code, message and line
listed for it in the script. A new type-level guarantee gets a file there and an entry in the script; the root
`tsc --noEmit` does not include the folder.
