import {
  Cause,
  Clock,
  Context,
  Effect,
  Exit,
  Option,
  type Scope,
  Tracer,
} from "effect"
import type { Inspection, Running } from "../machine/actor.ts"
import type { AnyMachine } from "../machine/definition.ts"
import type { Tagged } from "../machine/machine.ts"
import type { AnyRoute } from "../router/route.ts"
import type { RouterShape } from "../router/router.ts"

/**
 * What the core tells the features that watch an app: the event log
 * (`sigil/log`), the replay (`sigil/replay`), WebMCP (`sigil/webmcp`) and a
 * scene (`sigil/test`). The core (actors, the router, queries, ports,
 * diagnostics) calls this one Reference and imports none of them; each
 * provides it with its Layer, adding its hooks to the ones it is given
 * (`extend`). By default nothing watches: every hook is absent, and the core
 * checks for that before it allocates anything.
 */

/** What an entry records. */
export type Kind =
  | "navigate"
  | "loader"
  | "reload"
  | "invalidate"
  | "actor"
  | "transition"
  | "diagnostic"
  | "port"

/** A value that survives `JSON.stringify` unchanged. */
export type Json =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json }

/** An entry before the log numbers it. */
export interface Recorded {
  /** `Clock` milliseconds when it was recorded. */
  readonly at: number
  readonly kind: Kind
  readonly name: string
  readonly detail: Json
  readonly traceId?: string
  readonly spanId?: string
}

/** One piece of unfinished work, as a scene describes it when it cannot settle. */
export interface Busy {
  readonly what: string
  /**
   * It waits on something outside Effect (a Promise): settling waits for it
   * in real time instead of moving the `TestClock` on.
   */
  readonly outside?: boolean
}

/** An actor about to start, as the hooks see it. */
export interface Starting {
  readonly machine: AnyMachine
  readonly name: string
  /** `useMachine`'s `tools` option. */
  readonly tools: unknown
}

/** A started actor, as the hooks see it. */
export interface Started {
  readonly actor: Running<Tagged, Tagged>
  /** Shows `state` through the handle, without touching the actor (time travel). */
  readonly show: (state: Tagged) => void
}

/** How one actor is watched. */
export interface ActorHooks {
  /** Its id in the inspections (the event log's `<name>#<n>`); its name by default. */
  readonly id?: string
  /** The state it starts from instead of its machine's initial one. */
  readonly from?: Tagged
  /** Called with each inspection, in order. */
  readonly inspect?: (event: Inspection) => void | Effect.Effect<void>
  /** Runs once it started, in its Scope: closing it stops the actor. */
  readonly started?: (
    started: Started,
  ) => Effect.Effect<void, never, Scope.Scope>
}

/** The router, once it runs, as the hooks see it. */
export interface Routing {
  readonly router: RouterShape
  /** The leaf routes that render a page. */
  readonly routes: ReadonlyArray<AnyRoute>
  /** Goes to `href`, replacing the history entry; succeeds once its page is rendered. */
  readonly show: (href: string) => Effect.Effect<void>
}

export interface InstrumentationShape {
  /** Records an entry: what `note` writes to. */
  readonly record?: (entry: Recorded) => void
  /** While true, what the user does is ignored: events sent through a handle, navigations (time travel). */
  readonly paused?: () => boolean
  /** Runs `deliver` (a message from outside, through a port) now, or later while paused. */
  readonly deliver?: (deliver: () => void) => void
  /** Each actor about to start; runs in the actor's Scope. */
  readonly actor?: (
    actor: Starting,
  ) => Effect.Effect<ActorHooks, never, Scope.Scope>
  /** The router, once it runs; runs in the router's Scope. */
  readonly router?: (
    routing: Routing,
  ) => Effect.Effect<void, never, Scope.Scope>
  /** Adds `probe`, asked for the work still going on (a scene settling); returns its removal. */
  readonly busy?: (probe: () => Busy | undefined) => () => void
}

/** Nothing watches. */
const none: InstrumentationShape = {}

/** The hooks of the features provided; by default none. */
export const Instrumentation = Context.Reference<InstrumentationShape>(
  "sigil/Instrumentation",
  { defaultValue: () => none },
)

const both = <A extends ReadonlyArray<unknown>>(
  first: ((...args: A) => void) | undefined,
  second: ((...args: A) => void) | undefined,
): ((...args: A) => void) | undefined =>
  first === undefined
    ? second
    : second === undefined
      ? first
      : (...args) => {
          first(...args)
          second(...args)
        }

const andThen = <A>(
  first: ((a: A) => Effect.Effect<void, never, Scope.Scope>) | undefined,
  second: ((a: A) => Effect.Effect<void, never, Scope.Scope>) | undefined,
) =>
  first === undefined
    ? second
    : second === undefined
      ? first
      : (a: A) => Effect.andThen(first(a), second(a))

const inspectBoth =
  (
    first: (event: Inspection) => void | Effect.Effect<void>,
    second: (event: Inspection) => void | Effect.Effect<void>,
  ) =>
  (event: Inspection): void | Effect.Effect<void> => {
    const one = first(event)
    const two = second(event)
    return Effect.isEffect(one)
      ? Effect.isEffect(two)
        ? Effect.andThen(one, two)
        : one
      : two
  }

const hooksBoth = (first: ActorHooks, second: ActorHooks): ActorHooks => {
  const id = first.id ?? second.id
  const from = first.from ?? second.from
  const inspect =
    first.inspect === undefined
      ? second.inspect
      : second.inspect === undefined
        ? first.inspect
        : inspectBoth(first.inspect, second.inspect)
  const started = andThen(first.started, second.started)
  return {
    ...(id === undefined ? {} : { id }),
    ...(from === undefined ? {} : { from }),
    ...(inspect === undefined ? {} : { inspect }),
    ...(started === undefined ? {} : { started }),
  }
}

/** `outer`'s hooks, then `inner`'s. */
const combine = (
  outer: InstrumentationShape,
  inner: InstrumentationShape,
): InstrumentationShape => {
  if (outer === none) return inner
  const record = both(outer.record, inner.record)
  const paused =
    outer.paused === undefined
      ? inner.paused
      : inner.paused === undefined
        ? outer.paused
        : () => outer.paused!() || inner.paused!()
  const deliver =
    outer.deliver === undefined
      ? inner.deliver
      : inner.deliver === undefined
        ? outer.deliver
        : (run: () => void) => outer.deliver!(() => inner.deliver!(run))
  const actor =
    outer.actor === undefined
      ? inner.actor
      : inner.actor === undefined
        ? outer.actor
        : (starting: Starting) =>
            Effect.zipWith(
              outer.actor!(starting),
              inner.actor!(starting),
              hooksBoth,
            )
  const router = andThen(outer.router, inner.router)
  const busy =
    outer.busy === undefined
      ? inner.busy
      : inner.busy === undefined
        ? outer.busy
        : (probe: () => Busy | undefined) => {
            const one = outer.busy!(probe)
            const two = inner.busy!(probe)
            return () => {
              one()
              two()
            }
          }
  return {
    ...(record === undefined ? {} : { record }),
    ...(paused === undefined ? {} : { paused }),
    ...(deliver === undefined ? {} : { deliver }),
    ...(actor === undefined ? {} : { actor }),
    ...(router === undefined ? {} : { router }),
    ...(busy === undefined ? {} : { busy }),
  }
}

/**
 * The Instrumentation in scope with `hooks` added after its own: what a
 * feature's Layer provides. Features chained with `Layer.provide` (or
 * `provideMerge`) each see the ones provided around them, so all of them
 * watch; merged side by side, only one would.
 */
export const extend = <E, R>(
  hooks: Effect.Effect<InstrumentationShape, E, R>,
): Effect.Effect<InstrumentationShape, E, R> =>
  Effect.flatMap(Effect.service(Instrumentation), (outer) =>
    Effect.map(hooks, (inner) => combine(outer, inner)),
  )

const write = (
  record: (entry: Recorded) => void,
  kind: Kind,
  name: string,
  detail: Json,
) =>
  Effect.flatMap(Clock.currentTimeMillis, (at) =>
    Effect.map(Effect.serviceOption(Tracer.ParentSpan), (span) =>
      record(
        Option.isSome(span)
          ? {
              at,
              kind,
              name,
              detail,
              traceId: span.value.traceId,
              spanId: span.value.spanId,
            }
          : { at, kind, name, detail },
      ),
    ),
  )

/** Records an entry in the event log, with the current span's ids; nothing without one. */
export const note = (
  kind: Kind,
  name: string,
  detail: Json = null,
): Effect.Effect<void> =>
  Effect.flatMap(Effect.service(Instrumentation), ({ record }) =>
    record === undefined ? Effect.void : write(record, kind, name, detail),
  )

const outcomeOf = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isSuccess(exit)
    ? "success"
    : Cause.hasInterruptsOnly(exit.cause)
      ? "interrupted"
      : "failure"

/** Runs `self` and records one entry when it ends, with `ms` and `outcome` added to `detail`. */
export const timed = <A, E, R>(
  self: Effect.Effect<A, E, R>,
  kind: Kind,
  name: string,
  detail: { readonly [key: string]: Json },
): Effect.Effect<A, E, R> =>
  Effect.flatMap(Effect.service(Instrumentation), ({ record }) =>
    record === undefined
      ? self
      : Effect.flatMap(Clock.currentTimeMillis, (start) =>
          Effect.onExit(self, (exit) =>
            Effect.flatMap(Clock.currentTimeMillis, (end) =>
              write(record, kind, name, {
                ...detail,
                ms: end - start,
                outcome: outcomeOf(exit),
              }),
            ),
          ),
        ),
  )

/** Runs `self`, reported as `busy` while it runs. */
export const reporting = <A, E, R>(
  busy: Busy,
  self: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(Effect.service(Instrumentation), (instrumentation) =>
    instrumentation.busy === undefined
      ? self
      : Effect.acquireUseRelease(
          Effect.sync(() => instrumentation.busy!(() => busy)),
          () => self,
          (unwatch) => Effect.sync(unwatch),
        ),
  )

/** Adds `probe` until the Scope closes. */
export const watchBusy = (
  probe: () => Busy | undefined,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.flatMap(Effect.service(Instrumentation), ({ busy }) =>
    busy === undefined
      ? Effect.void
      : Effect.acquireRelease(
          Effect.sync(() => busy(probe)),
          (unwatch) => Effect.sync(unwatch),
        ).pipe(Effect.asVoid),
  )
