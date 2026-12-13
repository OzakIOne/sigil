import {
  Cause,
  Clock,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Tracer,
} from "effect"
import { type Accessor, SignalNode } from "../signal/core.ts"
import type { Travel } from "./entry.ts"

/**
 * The event log: one ordered list of what the app did (navigations, loaders,
 * reloads, invalidations, machine actors and transitions, diagnostics, port
 * messages). Code
 * records with `note`; nothing is recorded, and almost nothing runs, until
 * `EventLog.layer` (or `EventLog.layerRemote`) is provided. Each entry carries
 * the trace and span ids of the Effect span it was recorded in, so the
 * loaders of a navigation share its trace id.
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

export interface Entry {
  /** Position in the log, from 1. */
  readonly seq: number
  /** `Clock` milliseconds when it was recorded. */
  readonly at: number
  readonly kind: Kind
  readonly name: string
  readonly detail: Json
  readonly traceId?: string
  readonly spanId?: string
}

export interface EventLogShape {
  /** False for the default log, which records nothing. */
  readonly enabled: boolean
  /** Appends an entry; `note` is the way to call it from an Effect. */
  readonly record: (entry: Omit<Entry, "seq">) => void
  /** The entries kept, oldest first. */
  readonly entries: Accessor<ReadonlyArray<Entry>>
  /** Calls `listener` with each new entry; returns the unsubscribe. */
  readonly subscribe: (listener: (entry: Entry) => void) => () => void
  /** While paused, `record` keeps nothing: what time travel causes is not part of the session. */
  readonly pause: (paused: boolean) => void
  /** Calls `listener` with each travel request the devtools send (`layerRemote`); returns the unsubscribe. */
  readonly travel: (listener: (request: Travel) => void) => () => void
  /** Hands a travel request to the `travel` listeners. */
  readonly request: (request: Travel) => void
}

const disabled: EventLogShape = {
  enabled: false,
  record: () => {},
  entries: () => [],
  subscribe: () => () => {},
  pause: () => {},
  travel: () => () => {},
  request: () => {},
}

/** The current event log; by default one that records nothing. */
export const EventLog = Context.Reference<EventLogShape>("sigil/log/EventLog", {
  defaultValue: () => disabled,
})

/**
 * A log keeping the last `capacity` entries, in a ring: recording one is
 * O(1), and `entries` builds the array only when it is read after a change.
 */
export const makeLog = (capacity = 1000): EventLogShape => {
  let seq = 0
  const ring: Array<Entry> = []
  /** Where the oldest entry is, once the ring is full. */
  let oldest = 0
  /** Counts records, so readers of `entries` rerun once per change. */
  const version = new SignalNode(0)
  let shown: ReadonlyArray<Entry> | undefined = []
  const entries = (): ReadonlyArray<Entry> => {
    version.read()
    return (shown ??= [...ring.slice(oldest), ...ring.slice(0, oldest)])
  }
  const listeners = new Set<(entry: Entry) => void>()
  const travellers = new Set<(request: Travel) => void>()
  let paused = false
  return {
    enabled: true,
    record: (fields) => {
      if (paused) return
      const entry: Entry = { ...fields, seq: ++seq }
      if (ring.length < capacity) ring.push(entry)
      else {
        ring[oldest] = entry
        oldest = (oldest + 1) % capacity
      }
      shown = undefined
      version.write(seq)
      for (const listener of listeners) listener(entry)
    },
    entries,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    pause: (next) => {
      paused = next
    },
    travel: (listener) => {
      travellers.add(listener)
      return () => travellers.delete(listener)
    },
    request: (request) => {
      for (const listener of travellers) listener(request)
    },
  }
}

/** Provides an `EventLog` that keeps the last `capacity` (1000) entries. */
export const layer = (options: { readonly capacity?: number } = {}) =>
  Layer.sync(EventLog, () => makeLog(options.capacity))

const write = (log: EventLogShape, kind: Kind, name: string, detail: Json) =>
  Effect.flatMap(Clock.currentTimeMillis, (at) =>
    Effect.map(Effect.serviceOption(Tracer.ParentSpan), (span) =>
      log.record(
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

/** Records an entry in the current event log, with the current span's ids. */
export const note = (
  kind: Kind,
  name: string,
  detail: Json = null,
): Effect.Effect<void> =>
  Effect.flatMap(Effect.service(EventLog), (log) =>
    log.enabled ? write(log, kind, name, detail) : Effect.void,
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
  Effect.flatMap(Effect.service(EventLog), (log) =>
    log.enabled
      ? Effect.flatMap(Clock.currentTimeMillis, (start) =>
          Effect.onExit(self, (exit) =>
            Effect.flatMap(Clock.currentTimeMillis, (end) =>
              write(log, kind, name, {
                ...detail,
                ms: end - start,
                outcome: outcomeOf(exit),
              }),
            ),
          ),
        )
      : self,
  )
