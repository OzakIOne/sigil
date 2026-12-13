/* eslint-disable typescript/no-explicit-any -- a machine's handlers, guards and state work are typed by the
   machine; the runner sees them through effect-machine's untyped indexes */
import {
  Cause,
  Clock,
  Context,
  Effect,
  ErrorReporter,
  Exit,
  Fiber,
  Layer,
  Scope,
  SubscriptionRef,
} from "effect"
import { ActorSystemDefault, ActorSystemService } from "effect-machine"
import type { Tagged } from "./machine.ts"

/**
 * sigil's actor: it runs an effect-machine machine for `useMachine`. A send
 * is processed before it returns, as a plain function call: the transition's
 * guards and handler run, the state is written, the work of the state it
 * enters (`.spawn`, `.task`, `.timeout`) is forked into that state's Scope,
 * and subscribers are told. Events sent while one is processed (by a
 * subscriber, or by state work that sends at once) wait in order. A guard
 * or handler that returns an Effect runs in the actor's services; one that
 * suspends holds the events behind it until it ends.
 *
 * It reads the machine through the indexes effect-machine's own runtime
 * reads (`_findTransitions`, `_findSpawnEffects`, …) and keeps its
 * semantics: immediate transitions, `reenter`, postponed events, final
 * states, background work for the actor's life, a task's event dropped once
 * its state entry ended, child actors (`self.spawn`), and the inspection
 * events `@machine.spawn`, `.event`, `.transition`, `.task`, `.error` and
 * `.stop`. What it leaves out is what a component's machine has no use for:
 * replies (`ask`, `call`), supervision and restarts, persistence,
 * `self.latestTransition`, and the `.guard`, `.operation` and `.effect`
 * inspection events. A transition that dies, or state work that dies, stops
 * the actor and is reported to the `ErrorReporter`s.
 *
 * It allocates no fiber, queue or Scope while the machine only transitions,
 * and its methods live on a prototype, which is what makes thousands of live
 * machines cheap (bench/machines.ts).
 */

interface Transition {
  readonly handler: (context: {
    readonly state: any
    readonly event: any
  }) => unknown
  readonly guard?:
    | ((context: { readonly state: any; readonly event: any }) => unknown)
    | undefined
  readonly reenter?: boolean
}

interface StateEffect {
  readonly handler: (context: any) => Effect.Effect<unknown, unknown, never>
}

/** The parts of an effect-machine machine its runtime reads, and so does this one. */
export interface Definition {
  readonly _initial: (input: unknown) => Tagged
  readonly _findTransitions: (
    state: string,
    event: string,
  ) => ReadonlyArray<Transition>
  readonly _findImmediateTransitions: (
    state: string,
  ) => ReadonlyArray<Transition>
  readonly _findSpawnEffects: (state: string) => ReadonlyArray<StateEffect>
  readonly _backgroundEffectEntries: () => Iterable<StateEffect>
  readonly _isFinal: (state: string) => boolean
  readonly _hasPostponeRules: () => boolean
  readonly _shouldPostpone: (state: string, event: string) => boolean
}

/** What inspects an actor: effect-machine's `Inspector`. */
export interface Inspector {
  readonly onInspect: (event: any) => unknown
}

/** A running machine, as `useMachine`, the replay and WebMCP read it. */
export interface Actor<S extends Tagged, E extends Tagged> {
  readonly getSnapshot: () => S
  /** Processes `event` before it returns; dropped while `blocked()` and once the actor stopped. */
  readonly send: (event: E) => void
  /** Calls `listener` with each state written after this call, in order. */
  readonly subscribe: (listener: (state: S) => void) => () => void
  /** Stops the actor: interrupts its state's work and its background work, and waits for both. */
  readonly stop: Effect.Effect<void>
}

export interface ActorOptions {
  readonly id: string
  readonly input: unknown
  /** The state to start from instead of the machine's initial one. */
  readonly hydrate?: Tagged | undefined
  /** The services state work, Effect guards and handlers and inspectors run with, made when first needed. */
  readonly services: () => Context.Context<never>
  readonly inspector: Inspector | undefined
  /** While true, `send` drops events (time travel); the machine's own work still sends. */
  readonly blocked: () => boolean
}

const ReplyResult = Symbol.for("effect-machine/ReplyResult")
const DeferReply = Symbol.for("effect-machine/DeferReply")
const initEvent: Tagged = { _tag: "$init" }
const enterEvent: Tagged = { _tag: "$enter" }

/** The tag effect-machine's tasks read their inspector from. */
class ActorInspection extends Context.Service<ActorInspection, Inspector>()(
  "effect-machine/internal/inspection/ActorInspection",
) {}

/** An event a task sent: dropped when the state entry that ran the task has ended. */
class Owned {
  readonly owner: Scope.Scope
  readonly event: Tagged
  constructor(owner: Scope.Scope, event: Tagged) {
    this.owner = owner
    this.event = event
  }
}

/** A state a handler returned: unwraps effect-machine's reply results. */
const stateOf = (resolved: unknown): Tagged =>
  typeof resolved === "object" &&
  resolved !== null &&
  (ReplyResult in resolved || DeferReply in resolved)
    ? (resolved as unknown as { readonly state: Tagged }).state
    : (resolved as Tagged)

interface Step {
  readonly previousState: Tagged
  readonly newState: Tagged
  readonly event: Tagged
}

/** What one event did: the steps it took, and whether the state's lifecycle runs (a new tag, or a `reenter`). */
interface Processed {
  readonly steps: ReadonlyArray<Step>
  readonly lifecycle: boolean
}

const unchanged: Processed = { steps: [], lifecycle: false }

/**
 * One event's transition from `from`, then the immediate transitions of
 * each state it reaches. A guard or handler that returns an Effect is
 * yielded: the driver gives back its value (synchronous machines never
 * yield, so the generator runs in one `next()`).
 */
function* transitions(
  machine: Definition,
  from: Tagged,
  event: Tagged,
  candidates: ReadonlyArray<Transition>,
): Generator<Effect.Effect<unknown, unknown, never>, Processed, unknown> {
  let steps: Array<Step> | undefined
  let lifecycle = false
  let current = from
  let list = candidates
  for (let depth = 0; ; depth++) {
    if (depth > 100)
      throw new Error(
        "Immediate transition limit exceeded. Check for an eventless loop.",
      )
    let picked: Transition | undefined
    let resolved: unknown
    for (const candidate of list) {
      if (candidate.guard !== undefined) {
        let passed = candidate.guard({ state: current, event })
        if (Effect.isEffect(passed))
          passed = yield passed as Effect.Effect<unknown, unknown, never>
        if (passed !== true) continue
      }
      resolved = candidate.handler({ state: current, event })
      if (Effect.isEffect(resolved))
        resolved = yield resolved as Effect.Effect<unknown, unknown, never>
      picked = candidate
      break
    }
    if (picked === undefined) break
    const next = stateOf(resolved)
    if (picked.reenter === true || next._tag !== current._tag) lifecycle = true
    ;(steps ??= []).push({ previousState: current, newState: next, event })
    current = next
    list = machine._findImmediateTransitions(current._tag)
    if (list.length === 0) break
  }
  return steps === undefined ? unchanged : { steps, lifecycle }
}

const noListeners: ReadonlyArray<(state: Tagged) => void> = []

class Runner implements Actor<Tagged, Tagged> {
  readonly machine: Definition
  readonly options: ActorOptions
  state: Tagged
  stopped = false
  started = false
  /** True while an event is processed, and while an Effect it started is suspended. */
  busy = false
  queue: Array<Tagged | Owned> | undefined = undefined
  postponed: Array<Tagged | Owned> | undefined = undefined
  /** The Scope of the current state's work; none while it has none. */
  stateScope: Scope.Closeable | undefined = undefined
  /** The Scope of background work and of the implicit actor system. */
  actorScope: Scope.Closeable | undefined = undefined
  /** Replaced, never mutated, so a notification iterates the listeners it started with. */
  listeners: ReadonlyArray<(state: Tagged) => void> = noListeners
  stateRef: SubscriptionRef.SubscriptionRef<Tagged> | undefined = undefined
  services: Context.Context<never> | undefined = undefined
  system: unknown = undefined
  stopping: Fiber.Fiber<void> | undefined = undefined
  ownSelf: object | undefined = undefined

  constructor(machine: Definition, options: ActorOptions) {
    this.machine = machine
    this.options = options
    this.state = options.hydrate ?? machine._initial(options.input)
  }

  get stop(): Effect.Effect<void> {
    return Effect.suspend(() => this.shutdown())
  }

  getSnapshot(): Tagged {
    return this.state
  }

  send(event: Tagged): void {
    if (!this.options.blocked()) this.deliver(event)
  }

  subscribe(listener: (state: Tagged) => void): () => void {
    const registration = (next: Tagged) => listener(next)
    this.listeners = [...this.listeners, registration]
    return () => {
      this.listeners = this.listeners.filter((other) => other !== registration)
    }
  }

  context(): Context.Context<never> {
    if (this.services !== undefined) return this.services
    const base = this.options.services()
    const inspector = this.options.inspector
    return (this.services =
      inspector === undefined
        ? base
        : Context.add(base, ActorInspection, inspector))
  }

  emit(make: (timestamp: number) => object): void {
    const inspector = this.options.inspector
    if (inspector === undefined) return
    try {
      const result = inspector.onInspect(
        make(Effect.runSyncWith(this.context())(Clock.currentTimeMillis)),
      )
      if (Effect.isEffect(result))
        Effect.runForkWith(this.context())(
          Effect.ignoreCause(result as Effect.Effect<unknown, unknown, never>),
        )
    } catch {
      // An inspector's failure does not affect the machine.
    }
  }

  shutdown(): Effect.Effect<void> {
    if (this.stopping === undefined) {
      this.stopped = true
      this.queue = undefined
      this.postponed = undefined
      const finalState = this.state
      this.emit((timestamp) => ({
        type: "@machine.stop",
        actorId: this.options.id,
        generation: 0,
        finalState,
        timestamp,
      }))
      const scopes = [this.stateScope, this.actorScope].filter(
        (scope) => scope !== undefined,
      )
      this.stateScope = undefined
      this.actorScope = undefined
      this.stopping = Effect.runFork(
        Effect.forEach(scopes, (scope) => Scope.close(scope, Exit.void), {
          discard: true,
        }),
      )
    }
    return Effect.asVoid(Effect.exit(Fiber.join(this.stopping)))
  }

  /** Stops the actor after a defect, reporting it. */
  fail(cause: Cause.Cause<unknown>, phase: string, event: Tagged): void {
    if (this.stopped) return
    const state = this.state
    this.emit((timestamp) => ({
      type: "@machine.error",
      actorId: this.options.id,
      generation: 0,
      phase,
      state,
      event,
      error: Cause.pretty(cause),
      timestamp,
    }))
    if (!Cause.hasInterruptsOnly(cause)) {
      const reporters = Context.get(
        this.context(),
        ErrorReporter.CurrentErrorReporters,
      )
      if (reporters.size > 0)
        Effect.runForkWith(this.context())(
          ErrorReporter.report(cause).pipe(
            Effect.annotateLogs({ "effect_machine.actor.id": this.options.id }),
            Effect.ignoreCause,
          ),
        )
    }
    Effect.runFork(this.shutdown())
  }

  /**
   * Runs `run` to its end and gives `done` what it returned; an Effect it
   * yields runs in the actor's services, at once when it does not suspend.
   * Returns false when one suspended: `done` runs when it ends, then the
   * events that waited.
   */
  drive(
    run: Generator<Effect.Effect<unknown, unknown, never>, Processed, unknown>,
    done: (processed: Processed) => void,
    failed: (cause: Cause.Cause<unknown>) => void,
    resumed?: Exit.Success<unknown, unknown>,
  ): boolean {
    let input = resumed
    for (;;) {
      let result: IteratorResult<
        Effect.Effect<unknown, unknown, never>,
        Processed
      >
      try {
        result = input === undefined ? run.next() : run.next(input.value)
      } catch (defect) {
        failed(Cause.die(defect))
        return true
      }
      if (result.done === true) {
        done(result.value)
        return true
      }
      const fiber = Effect.runForkWith(this.context())(result.value)
      const exit = fiber.pollUnsafe()
      if (exit === undefined) {
        fiber.addObserver((exit) => {
          if (Exit.isFailure(exit)) failed(exit.cause)
          else if (!this.drive(run, done, failed, exit)) return
          this.drain()
        })
        return false
      }
      if (Exit.isFailure(exit)) {
        failed(exit.cause)
        return true
      }
      input = exit
    }
  }

  get self(): object {
    if (this.ownSelf !== undefined) return this.ownSelf
    const stateRef = () =>
      (this.stateRef ??= Effect.runSync(SubscriptionRef.make(this.state)))
    return (this.ownSelf = {
      get state() {
        return stateRef()
      },
      send: (event: Tagged) => Effect.sync(() => this.deliver(event)),
      client: {
        send: (event: Tagged) => this.deliver(event),
        getSnapshot: () => this.state,
        subscribe: (listener: (state: Tagged) => void) =>
          this.subscribe(listener),
      },
      spawn: (childId: string, child: unknown) =>
        Effect.suspend(() => {
          const actors = this.systemOf() as {
            readonly spawn: (
              id: string,
              machine: unknown,
            ) => Effect.Effect<unknown>
          }
          return actors
            .spawn(`${this.options.id}/${childId}`, child)
            .pipe(Effect.provideService(ActorSystemService, actors as never))
        }),
      _sendOwned: (owner: Scope.Scope, event: Tagged) =>
        Effect.sync(() => {
          if (this.stopped || owner !== this.stateScope) return
          ;(this.queue ??= []).push(new Owned(owner, event))
          if (!this.busy) this.drain()
        }),
      reply: () => Effect.succeed(false),
    })
  }

  systemOf(): unknown {
    if (this.system !== undefined) return this.system
    const own = Context.getOption(this.context(), ActorSystemService)
    if (own._tag === "Some") return (this.system = own.value)
    const scope = (this.actorScope ??= Scope.makeUnsafe())
    return (this.system = Context.get(
      Effect.runSync(Layer.buildWithScope(ActorSystemDefault, scope)),
      ActorSystemService,
    ))
  }

  /** Forks `effect` (state work, or background work) in `scope`; `exited` sees how it ended. */
  fork(
    effect: StateEffect,
    state: Tagged,
    event: Tagged,
    scope: Scope.Closeable,
    exited: (exit: Exit.Exit<unknown, unknown>) => void,
  ): void {
    const fiber = Effect.runSyncWith(this.context())(
      Effect.forkIn(
        Effect.provideService(
          Effect.suspend(() => {
            const system = () => this.systemOf()
            return effect.handler({
              actorId: this.options.id,
              generation: 0,
              state,
              event,
              self: this.self,
              // An actor system is made only for work that reads it.
              get system() {
                return system()
              },
            })
          }),
          Scope.Scope,
          scope,
        ),
        scope,
        { startImmediately: true },
      ),
    )
    const exit = fiber.pollUnsafe()
    if (exit !== undefined) exited(exit)
    else fiber.addObserver(exited)
  }

  /** Starts the work of the state just entered, in a new Scope. */
  enter(
    entered: Tagged,
    failStart?: (cause: Cause.Cause<unknown>) => void,
  ): void {
    const effects = this.machine._findSpawnEffects(entered._tag)
    if (effects.length === 0) return
    const scope = (this.stateScope = Scope.makeUnsafe())
    for (const effect of effects) {
      if (this.stopped || this.stateScope !== scope) return
      this.fork(effect, entered, enterEvent, scope, (exit) => {
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          if (failStart !== undefined && !this.started) failStart(exit.cause)
          else this.fail(exit.cause, "spawn", enterEvent)
        }
      })
    }
  }

  notify(next: Tagged): void {
    for (const listener of this.listeners)
      try {
        listener(next)
      } catch {
        // A subscriber's failure does not affect the machine.
      }
  }

  /** Writes what one event did. */
  commit(processed: Processed): void {
    const { steps, lifecycle } = processed
    if (steps.length === 0) return
    const next = steps[steps.length - 1]!.newState
    if (lifecycle && this.stateScope !== undefined) {
      const left = this.stateScope
      this.stateScope = undefined
      Effect.runFork(Scope.close(left, Exit.void))
    }
    if (this.options.inspector !== undefined)
      for (const step of steps)
        this.emit((timestamp) => ({
          type: "@machine.transition",
          actorId: this.options.id,
          generation: 0,
          fromState: step.previousState,
          toState: step.newState,
          event: step.event,
          timestamp,
        }))
    this.state = next
    if (this.stateRef !== undefined)
      Effect.runSync(SubscriptionRef.set(this.stateRef, next))
    if (lifecycle) this.enter(next)
    this.notify(next)
    if (!lifecycle) return
    if (this.machine._isFinal(next._tag)) Effect.runFork(this.shutdown())
    else if (this.postponed !== undefined && this.postponed.length > 0)
      (this.queue ??= []).unshift(...this.postponed.splice(0))
  }

  /** Processes one event; false when an Effect it started suspended. */
  advance(queued: Tagged | Owned): boolean {
    let event: Tagged
    if (queued instanceof Owned) {
      if (queued.owner !== this.stateScope) return true
      event = queued.event
    } else event = queued
    const from = this.state
    const machine = this.machine
    if (
      machine._hasPostponeRules() &&
      machine._shouldPostpone(from._tag, event._tag)
    ) {
      ;(this.postponed ??= []).push(queued)
      return true
    }
    if (this.options.inspector !== undefined)
      this.emit((timestamp) => ({
        type: "@machine.event",
        actorId: this.options.id,
        generation: 0,
        state: from,
        event,
        timestamp,
      }))
    const candidates = machine._findTransitions(from._tag, event._tag)
    if (candidates.length === 0) return true
    return this.drive(
      transitions(machine, from, event, candidates),
      (processed) => this.commit(processed),
      (cause) => this.fail(cause, "transition", event),
    )
  }

  drain(): void {
    this.busy = true
    const queue = this.queue
    while (queue !== undefined && queue.length > 0 && !this.stopped)
      if (!this.advance(queue.shift()!)) return
    this.busy = false
  }

  /** Processes `event`, or queues it behind the one being processed. */
  deliver(event: Tagged): void {
    if (this.stopped) return
    if (this.busy) {
      ;(this.queue ??= []).push(event)
      return
    }
    this.busy = true
    if (!this.advance(event)) return
    this.drain()
  }

  /** Runs the initial state's immediate transitions, starts background work and the initial state's work. */
  begin(): Effect.Effect<void> {
    return Effect.suspend(() => {
      const machine = this.machine
      const initialState = this.state
      this.emit((timestamp) => ({
        type: "@machine.spawn",
        actorId: this.options.id,
        generation: 0,
        initialState,
        timestamp,
      }))
      this.busy = true
      let failure: Cause.Cause<unknown> | undefined
      const settled = this.drive(
        transitions(
          machine,
          initialState,
          initEvent,
          machine._findTransitions(initialState._tag, initEvent._tag),
        ),
        ({ steps }) => {
          if (steps.length === 0) return
          for (const step of steps)
            this.emit((timestamp) => ({
              type: "@machine.transition",
              actorId: this.options.id,
              generation: 0,
              fromState: step.previousState,
              toState: step.newState,
              event: initEvent,
              timestamp,
            }))
          this.state = steps[steps.length - 1]!.newState
          this.notify(this.state)
        },
        (cause) => {
          failure = cause
        },
      )
      if (!settled)
        failure = Cause.die(
          new Error(
            "useMachine: an initial transition suspended; make its guards and handlers synchronous.",
          ),
        )
      if (failure === undefined)
        for (const background of machine._backgroundEffectEntries())
          this.fork(
            background,
            this.state,
            initEvent,
            (this.actorScope ??= Scope.makeUnsafe()),
            (exit) => {
              if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause))
                this.fail(exit.cause, "background", initEvent)
            },
          )
      if (failure === undefined)
        this.enter(this.state, (cause) => {
          failure = cause
        })
      if (failure !== undefined) {
        const cause = failure
        return Effect.andThen(this.shutdown(), Effect.failCause(cause))
      }
      this.started = true
      if (machine._isFinal(this.state._tag)) return this.shutdown()
      this.drain()
      return Effect.void
    }).pipe(Effect.orDie)
  }
}

/**
 * Starts an actor for `machine` and runs its initial state's work; it stops
 * when the Scope closes, after that work has been interrupted.
 */
export const start = <S extends Tagged, E extends Tagged>(
  machine: Definition,
  options: ActorOptions,
): Effect.Effect<Actor<S, E>, never, Scope.Scope> =>
  Effect.suspend(() => {
    const runner = new Runner(machine, options)
    return Effect.as(
      Effect.andThen(
        Effect.addFinalizer(() => runner.shutdown()),
        runner.begin(),
      ),
      runner as unknown as Actor<S, E>,
    )
  })
