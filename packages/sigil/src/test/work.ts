import { Context, Effect } from "effect"

/**
 * Work the app has going on that a scene waits for when it settles: a
 * navigation, a background reload, a `resource` lookup, a page module being
 * imported. The router and `resource` report theirs here; by default nobody
 * listens. Kept apart from `sigil/test` so the router does not bundle it.
 */

/** One piece of unfinished work, as a scene describes it when it cannot settle. */
export interface Busy {
  readonly what: string
  /**
   * It waits on something outside Effect (a Promise): settling waits for it
   * in real time instead of moving the `TestClock` on.
   */
  readonly outside?: boolean
}

export interface WorkShape {
  /** Adds `probe`, asked for the work still going on; returns its removal. */
  readonly watch: (probe: () => Busy | undefined) => () => void
}

const unwatched: WorkShape = { watch: () => () => {} }

/** Where work is reported; a scene provides one, apps have none. */
export const Work = Context.Reference<WorkShape>("sigil/test/Work", {
  defaultValue: () => unwatched,
})

/** Runs `self`, reported as `busy` while it runs. */
export const reporting = <A, E, R>(
  busy: Busy,
  self: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(Effect.service(Work), (work) =>
    work === unwatched
      ? self
      : Effect.acquireUseRelease(
          Effect.sync(() => work.watch(() => busy)),
          () => self,
          (unwatch) => Effect.sync(unwatch),
        ),
  )
