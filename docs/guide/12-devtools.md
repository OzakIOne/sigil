# Devtools

In `vite dev`, an app shows what it does in a panel on the page: the actors running now and their state, the
event log, the router, the diagnostics and the replay's timeline. It is `@sigil/devtools`, one Layer:

```ts snippets/devtools.test.ts
const App = app.pipe(
  Layer.provide(DevtoolsPanel.layer),
  Layer.provide(Replay.layer),
  Layer.provide(EventLog.layer()),
)
```

Provide it around the Layer that renders the app (so it sees the app's actors and router) and inside
`EventLog.layer` (it reads the log) and `Replay.layer` (for the timeline; without it, that tab says so). In a
production build `DevtoolsPanel.layer` is `Layer.empty`: the panel's code is imported only behind
`import.meta.env.DEV`, so it adds nothing to the bundle (27 bytes on the notes example).

A button at the bottom right opens it. The panel is a sigil app (kit `Tabs`, `@sigil/design`'s styles) in a
shadow root, so the app's CSS does not reach it and its CSS does not reach the app. It renders **unwatched**:
its own actors are not in the event log, the replay, WebMCP or its own list, and it keeps working while the
replay travels and the app is read-only.

| Tab         | Shows                                                                                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actors      | each running actor, `<machine name>#<n>` as in the event log, and its live state, Schema-encoded                                                            |
| Event log   | the entries, grouped by trace (a navigation's start, loaders and commit together); one button per kind turns it on or off                                   |
| Router      | the location (and the one loading), each match with its status and the time and outcome of its last loader run; the last loader runs                        |
| Diagnostics | each reported code with where, what happened and the fix                                                                                                    |
| Timeline    | the replay's steps: Back, Forward, Resume, a click on a step goes to it; Export recording downloads the log as a `Recording`, Load recording travels in one |

What the panel reads is `Inspector` from `sigil/devtools` (`Inspector.layer`: the running actors and the
router, through the instrumentation), the `EventLog` and the `Replay`: another panel, or a test, can read the
same.

Hot updates, the other half of `vite dev`, are in [Views](03-views.md#hot-updates).
