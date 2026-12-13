import { Context, Effect, Layer, Option, Schema, type Scope } from "effect"
import { makeInspector } from "effect-machine"
import { Entry } from "../log/entry.ts"
import { computedOf, encodeComputed } from "../machine/computed.ts"
import {
  type Entry as LogEntry,
  EventLog,
  type EventLogShape,
  type Json,
  note,
} from "../log/log.ts"
import { type Accessor, batch, signal, untrack } from "../signal/core.ts"

/**
 * Replayable sessions. With an `EventLog`, every machine actor `useMachine`
 * starts records its start (an `actor` entry with its Schema-encoded state),
 * each transition (the encoded event's `fields` and the encoded resulting
 * `state`) and its stop; the router records each navigation it commits.
 * That log is the session, and `Replay` travels in it.
 *
 * Going to a seq shows every live actor's recorded state through its handle
 * (the signals views read, so views update fine-grained) and puts the router
 * at the recorded location. The actors are not touched: no state work
 * (`.task`, `.spawn`, `.timeout`) starts or runs again. While travelling the
 * app is read-only: events sent through a handle and router navigations are
 * ignored, and what the travel itself causes (its router moves, the actors
 * they mount and stop) is not recorded. Live work keeps running and is
 * recorded: a task that ends while travelling sends its event to the actor,
 * whose new state shows on `resume`. A message that comes in through a port
 * (`sigil/port`) while travelling is held, and delivered on `resume` in the
 * order it came. `resume` shows the live app again; an
 * actor that a travel navigation removed and `resume` mounts again starts
 * from its last live state (Effect-machine's `hydrate`).
 *
 * Actors are matched by name (`useMachine`'s `name` option) and start order
 * among the actors alive at that seq, so a page mounted again, or a fresh
 * app given an exported session, finds its recorded states.
 */

/** An exported session: the event log's entries, oldest first. */
export const Session = Schema.Struct({ entries: Schema.Array(Entry) })
export type Session = typeof Session.Type

/** A live actor as the replay sees it. */
interface Mounted {
  readonly name: string
  readonly decode: (state: Json) => Option.Option<unknown>
  /** The actor's own state. */
  readonly snapshot: () => unknown
  /** Shows `state` through the handle, without touching the actor. */
  readonly show: (state: unknown) => void
}

/** The router as the replay sees it. */
export interface Place {
  readonly href: () => string
  /** Goes to `href` (replacing the history entry); succeeds once its page is rendered. */
  readonly show: (href: string) => Effect.Effect<void>
}

export interface ReplayShape {
  /** The seq shown while travelling; `undefined` while live. */
  readonly at: Accessor<number | undefined>
  /** Whether the app is travelling, read without subscribing. */
  readonly travelling: () => boolean
  /** The seqs travel steps through: each transition and each committed navigation. */
  readonly steps: Accessor<ReadonlyArray<number>>
  /** The session recorded so far, to export with the `Session` Schema. */
  readonly session: () => Session
  /**
   * Shows the app as it was right after entry `seq`: each live actor in its
   * recorded state, the router at its recorded location.
   */
  readonly goTo: (seq: number) => Effect.Effect<void>
  /** Goes to the step before the one shown (from live: before the last step). */
  readonly back: Effect.Effect<void>
  /** Goes to the step after the one shown; at the last one, stays. */
  readonly forward: Effect.Effect<void>
  /** Leaves travelling: the router goes back to the live location and every handle shows its actor's state. */
  readonly resume: Effect.Effect<void>
  /** Travels in an exported session instead of this app's log, at its last step. */
  readonly load: (session: Session) => Effect.Effect<void>
  /** @internal `useMachine`'s side: the state an actor mounted now starts from. */
  readonly hydrate: (
    name: string,
    decode: (state: Json) => Option.Option<unknown>,
  ) => Option.Option<unknown>
  /**
   * @internal `useMachine`'s side: registers a live actor; returns the
   * unregister, and while travelling the recorded state its handle shows first.
   */
  readonly attach: (actor: Mounted) => {
    readonly detach: () => void
    readonly past: Option.Option<unknown>
  }
  /** @internal `Router.make`'s side: registers the router; returns the unregister. */
  readonly place: (place: Place) => () => void
  /**
   * @internal A port's side: runs `deliver` now while live; while travelling,
   * holds it and runs it on `resume`, in arrival order, once the handles show
   * their actors again.
   */
  readonly whenLive: (deliver: () => void) => void
}

const live: ReplayShape = {
  at: () => undefined,
  travelling: () => false,
  steps: () => [],
  session: () => ({ entries: [] }),
  goTo: () => Effect.void,
  back: Effect.void,
  forward: Effect.void,
  resume: Effect.void,
  load: () => Effect.void,
  hydrate: () => Option.none(),
  attach: () => ({ detach: () => {}, past: Option.none() }),
  place: () => () => {},
  whenLive: (deliver) => deliver(),
}

/** The current replay; by default one that never travels. */
export const Replay = Context.Reference<ReplayShape>("sigil/replay/Replay", {
  defaultValue: () => live,
})

const detailOf = (entry: LogEntry): { readonly [key: string]: Json } =>
  typeof entry.detail === "object" &&
  entry.detail !== null &&
  !Array.isArray(entry.detail)
    ? (entry.detail as { readonly [key: string]: Json })
    : {}

const isStep = (entry: LogEntry) =>
  entry.kind === "transition" ||
  (entry.kind === "navigate" && entry.name === "commit")

const stepsOf = (entries: ReadonlyArray<LogEntry>) =>
  entries.filter(isStep).map((entry) => entry.seq)

interface Recorded {
  readonly name: string
  state: Json
}

/** What a session says right after `seq`: the actors alive then, by name in start order, and the location. */
const restore = (entries: ReadonlyArray<LogEntry>, seq: number) => {
  const actors = new Map<string, Recorded>()
  let href: string | undefined
  for (const entry of entries) {
    if (entry.seq > seq) break
    const detail = detailOf(entry)
    if (entry.kind === "navigate") {
      if (entry.name === "commit" && typeof detail.href === "string")
        href = detail.href
      continue
    }
    const id = detail.actor
    if (typeof id !== "string") continue
    if (entry.kind === "actor" && detail.phase === "stop") actors.delete(id)
    else if (entry.kind === "actor" || entry.kind === "transition") {
      const state = detail.state ?? null
      const known = actors.get(id)
      if (known === undefined) actors.set(id, { name: entry.name, state })
      else known.state = state
    }
  }
  const byName = new Map<string, Array<Recorded>>()
  for (const actor of actors.values())
    byName.set(actor.name, [...(byName.get(actor.name) ?? []), actor])
  return { byName, href }
}

/** A replay over `log`: travels in its entries, or in a loaded session. */
export const make = (log: EventLogShape): ReplayShape => {
  const at = signal<number | undefined>(undefined)
  const loaded = signal<ReadonlyArray<LogEntry> | undefined>(undefined)
  /** While travelling: the entries travelled in, and the app's own when travel began. */
  let tape: ReadonlyArray<LogEntry> | undefined
  let own: ReadonlyArray<LogEntry> = []
  let liveHref: string | undefined
  /** Live actors in start order. */
  const actors: Array<Mounted> = []
  let router: Place | undefined
  /** What came in through ports while travelling, delivered on `resume`. */
  const held: Array<() => void> = []

  const stateOf = (
    byName: ReadonlyMap<string, ReadonlyArray<Recorded>>,
    actor: Mounted,
    rank: number,
  ) => {
    const recorded = byName.get(actor.name)?.[rank]
    return recorded === undefined ? Option.none() : actor.decode(recorded.state)
  }

  /** Shows every live actor's state at `seq`, in one batch; an actor the session does not know shows its own. */
  const show = (seq: number) => {
    const { byName } = restore(tape ?? [], seq)
    const ranks = new Map<string, number>()
    batch(() => {
      for (const actor of actors) {
        const rank = ranks.get(actor.name) ?? 0
        ranks.set(actor.name, rank + 1)
        const state = stateOf(byName, actor, rank)
        actor.show(Option.isSome(state) ? state.value : actor.snapshot())
      }
    })
  }

  /** Moves the router; the navigation it causes, and the actors it mounts and stops, are not recorded. */
  const moveTo = (href: string | undefined) =>
    router !== undefined && href !== undefined && href !== router.href()
      ? Effect.andThen(
          Effect.sync(() => log.pause(true)),
          Effect.ensuring(
            router.show(href),
            Effect.sync(() => log.pause(false)),
          ),
        )
      : Effect.void

  const begin = () => {
    if (tape !== undefined) return
    own = untrack(log.entries)
    liveHref = router?.href()
    tape = loaded.peek() ?? own
  }

  const goTo = (seq: number): Effect.Effect<void> =>
    Effect.suspend(() => {
      begin()
      at.set(seq)
      return Effect.andThen(
        moveTo(restore(tape!, seq).href),
        Effect.sync(() => show(seq)),
      )
    })

  const step = (by: -1 | 1) =>
    Effect.suspend(() => {
      const all = stepsOf(tape ?? loaded.peek() ?? untrack(log.entries))
      const current = at.peek()
      const target =
        current === undefined
          ? by === -1
            ? (all.at(-2) ?? all[0])
            : undefined
          : by === 1
            ? all.find((seq) => seq > current)
            : all.findLast((seq) => seq < current)
      return target === undefined ? Effect.void : goTo(target)
    })

  const resume = Effect.suspend(() => {
    if (tape === undefined) return Effect.void
    // Still travelling while the router goes back: actors it mounts start from their live state.
    tape = own
    return Effect.andThen(
      moveTo(liveHref),
      Effect.sync(() => {
        tape = undefined
        loaded.set(undefined)
        at.set(undefined)
        batch(() => {
          for (const actor of actors) actor.show(actor.snapshot())
        })
        for (const deliver of held.splice(0)) deliver()
      }),
    )
  })

  return {
    at,
    travelling: () => tape !== undefined,
    steps: () => stepsOf(loaded() ?? log.entries()),
    session: () => ({ entries: untrack(log.entries) }),
    goTo,
    back: step(-1),
    forward: step(1),
    resume,
    load: (session) =>
      Effect.suspend(() => {
        loaded.set(session.entries)
        if (tape !== undefined) tape = session.entries
        const last = stepsOf(session.entries).at(-1)
        return last === undefined ? Effect.void : goTo(last)
      }),
    hydrate: (name, decode) => {
      if (tape === undefined) return Option.none()
      const recorded = restore(own, Infinity).byName.get(name)
      const rank = actors.filter((actor) => actor.name === name).length
      const state = recorded?.[rank]?.state
      return state === undefined ? Option.none() : decode(state)
    },
    attach: (actor) => {
      actors.push(actor)
      const remove = () => {
        const i = actors.indexOf(actor)
        if (i !== -1) actors.splice(i, 1)
      }
      const seq = at.peek()
      if (seq === undefined || tape === undefined)
        return { detach: remove, past: Option.none() }
      // Mounted while travelling (a branch a past state opens, a page a router move mounts): its
      // handle starts at its recorded state, matched by name and rank among the live actors.
      const rank =
        actors.filter((other) => other.name === actor.name).length - 1
      return {
        detach: remove,
        past: stateOf(restore(tape, seq).byName, actor, rank),
      }
    },
    place: (place) => {
      router = place
      return () => {
        if (router === place) router = undefined
      }
    },
    whenLive: (deliver) => {
      if (tape === undefined) deliver()
      else held.push(deliver)
    },
  }
}

/**
 * Provides `Replay` over the current `EventLog`: provide `EventLog.layer`
 * (or `layerRemote`) to it, and it to the router and `render`. Travel
 * requests from the devtools (`go_to`, through `layerRemote`) are applied.
 */
export const layer = Layer.effect(
  Replay,
  Effect.gen(function* () {
    const log = yield* EventLog
    const replay = make(log)
    const services = yield* Effect.context<never>()
    const unsubscribe = log.travel((request) =>
      Effect.runForkWith(services)(
        request.seq === undefined ? replay.resume : replay.goTo(request.seq),
      ),
    )
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    return replay
  }),
)

interface Tagged {
  readonly _tag: string
}

/** A machine as `track` reads it. */
interface Schemas {
  readonly stateSchema: unknown
  readonly eventSchema: unknown
}

const json = (schema: unknown) =>
  Schema.toCodecJson(schema as Schema.Codec<unknown, unknown>)

/** A machine's state codecs, made once per machine. */
interface Codecs {
  readonly encodeState: (input: unknown) => Option.Option<unknown>
  readonly decode: (state: Json) => Option.Option<unknown>
  readonly encodeEvent: (input: unknown) => Option.Option<unknown>
}
const codecs = new WeakMap<object, Codecs>()
const codecsOf = (machine: Schemas): Codecs => {
  let known = codecs.get(machine.stateSchema as object)
  if (known === undefined) {
    const state = json(machine.stateSchema)
    known = {
      encodeState: Schema.encodeUnknownOption(state),
      decode: Schema.decodeUnknownOption(state) as (
        state: Json,
      ) => Option.Option<unknown>,
      encodeEvent: Schema.encodeUnknownOption(json(machine.eventSchema)),
    }
    codecs.set(machine.stateSchema as object, known)
  }
  return known
}

/** Actors started so far per name, per log: an actor's id in the session is `<name>#<n>`. */
const started = new WeakMap<EventLogShape, Map<string, number>>()

const encoded = (
  encode: (input: unknown) => Option.Option<unknown>,
  value: unknown,
) => Option.getOrNull(encode(value)) as Json

/**
 * `useMachine`'s hook: before the actor starts, its id, the inspector that
 * records it and the state it starts from; once started, `attach` registers
 * its handle with the replay (and records its stop when the Scope closes).
 * A machine's computed values are recorded next to each state it records.
 */
export const track = Effect.fnUntraced(function* (
  machine: Schemas,
  name: string,
) {
  const log = yield* EventLog
  const replay = yield* Replay
  const { encodeState, decode, encodeEvent } = codecsOf(machine)
  const computed = computedOf(machine)
  /** The encoded state, with its computed values when the machine has some. */
  const recorded = (state: unknown): { readonly [key: string]: Json } =>
    computed === undefined
      ? { state: encoded(encodeState, state) }
      : {
          state: encoded(encodeState, state),
          computed: encodeComputed(computed, state) as Json,
        }
  let inspector: ReturnType<typeof makeInspector<Tagged, Tagged>> | undefined
  let id = name
  if (log.enabled) {
    const counts = started.get(log) ?? new Map<string, number>()
    started.set(log, counts)
    const n = (counts.get(name) ?? 0) + 1
    counts.set(name, n)
    id = `${name}#${n}`
    inspector = makeInspector<Tagged, Tagged>((event) => {
      if (event.type === "@machine.spawn")
        return note("actor", name, {
          actor: id,
          phase: "start",
          ...recorded(event.initialState),
        })
      if (event.type !== "@machine.transition") return undefined
      const { _tag, ...fields } = (encoded(encodeEvent, event.event) ?? {
        _tag: event.event._tag,
      }) as { readonly _tag: string; readonly [key: string]: Json }
      return note("transition", name, {
        actor: id,
        from: event.fromState._tag,
        to: event.toState._tag,
        event: _tag,
        fields,
        ...recorded(event.toState),
      })
    })
  }
  const hydrate = replay.hydrate(name, decode)
  const attach = (actor: Omit<Mounted, "name" | "decode">) =>
    Effect.gen(function* () {
      const { detach, past } = replay.attach({ ...actor, name, decode })
      yield* Effect.addFinalizer(() =>
        Effect.andThen(
          Effect.sync(detach),
          log.enabled
            ? note("actor", name, { actor: id, phase: "stop" })
            : Effect.void,
        ),
      )
      return {
        /** Whether the app is travelling: sends are ignored and the actor's own changes are not shown. */
        travelling: replay.travelling,
        /** The state the handle shows first: the recorded one while travelling, else the actor's. */
        shown: Option.getOrElse(past, actor.snapshot),
      }
    }) as Effect.Effect<
      { readonly travelling: () => boolean; readonly shown: unknown },
      never,
      Scope.Scope
    >
  return {
    /** The actor's id: `<name>#<n>` with an event log, else its name. */
    id,
    inspector,
    /** The state the actor starts from, when the replay has one for it. */
    hydrate: Option.getOrUndefined(hydrate),
    attach,
  }
})
