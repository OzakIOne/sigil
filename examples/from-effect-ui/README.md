# effect/ui's examples, ported to sigil

`pnpm -F @sigil/example-from-effect-ui dev`. One app, one route per example from
`effect-v4/examples/ui`: `counter`, `counters`, `interrupting-commands` (`/uploads`), `snake`,
`file-preview` and `auth` (`/auth`). Each `*.test.ts` translates effect/ui's Story, Scene and Play suites;
each `describe` names the effect/ui file it comes from.

Where the port differs from effect/ui, and what sigil lacks, is commented where it happens (search for "effect/ui").
