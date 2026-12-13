import {
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Logger,
  References,
  Scheduler,
  Schema,
  Scope,
  Supervisor,
} from "effect"
import { Inspector } from "../machine/actor.ts"
import { Reactivity } from "effect/reactivity"
import type { TestClock } from "effect/testing"
import { render } from "../dom/host.ts"
import {
  EventLog,
  type Entry,
  type Json,
  type Kind,
  layer as eventLogLayer,
} from "../log/log.ts"
import type { Child, ServicesOf } from "../render/view.ts"
import { History } from "../router/history.ts"
import { describe, isVisible, type Locator, type TextMatch } from "./locator.ts"
import { type Busy, Work } from "./work.ts"

/**
 * A scene: the app rendered into happy-dom, in memory at a URL, with the
 * services the test gives it, driven by steps a user takes. Every step and
 * assertion settles first (and a step after it acts): it runs what is
 * scheduled, then, while the router, a machine's task or a `resource` is
 * still busy, moves the `TestClock` to the next timer, so a slow loader or
 * task finishes at unit speed. A defect, a typed failure nobody handles, an
 * error-level log (every `SIGIL_*` error report) or a listener that throws
 * fails the step that caused it, unless the step is wrapped in
 * `expectFailure`.
 */

/** Why a step or an assertion failed. */
export class SceneError extends Schema.TaggedError<SceneError>()("SceneError", {
  message: Schema.String,
}) {}

/** Options of a step. */
export interface StepOptions {
  /**
   * Names (`useMachine`'s `name`) of machines whose task may still run when
   * the step ends: settling does not wait for it, until it ends or
   * `scene.settle` waits for everything.
   */
  readonly running?: ReadonlyArray<string>
}

export interface Expectation {
  /** The element's shown text matches (a string exactly, whitespace normalized). */
  readonly toHaveText: (match: TextMatch) => Effect.Effect<void, SceneError>
  /** The texts of every element the locator matches, in document order. */
  readonly toHaveTexts: (
    matches: ReadonlyArray<TextMatch>,
  ) => Effect.Effect<void, SceneError>
  readonly toBeVisible: Effect.Effect<void, SceneError>
  /** No shown element matches: none at all, or the one matched is hidden. */
  readonly toBeHidden: Effect.Effect<void, SceneError>
  readonly toBeDisabled: Effect.Effect<void, SceneError>
  readonly toBeEnabled: Effect.Effect<void, SceneError>
  /** A form control's value. */
  readonly toHaveValue: (value: string) => Effect.Effect<void, SceneError>
  readonly toBeFocused: Effect.Effect<void, SceneError>
  /** An attribute's value; `null` for absent. */
  readonly toHaveAttribute: (
    name: string,
    value: string | null,
  ) => Effect.Effect<void, SceneError>
}

export interface Scene<in R = never> {
  /** Where the app is rendered: what locators search. */
  readonly root: HTMLElement
  /** Pointer down, focus, pointer up and click on the one element `locator` matches; it must be shown and enabled. */
  readonly click: (
    locator: Locator,
    options?: StepOptions,
  ) => Effect.Effect<void, SceneError>
  /** Focuses the field and types `text` in it, one key and `input` event per character, replacing what it held. */
  readonly type: (
    locator: Locator,
    text: string,
    options?: StepOptions,
  ) => Effect.Effect<void, SceneError>
  /**
   * Presses `key` (`"Enter"`, `"Escape"`, `"ArrowLeft"`, `"Shift+Tab"`) on
   * the element `locator` matches (focused first), else on the focused one.
   * Enter and Space activate a button or a link, Enter in a form's field
   * submits it, Tab moves the focus, unless a listener prevents it.
   */
  readonly press: (
    key: string,
    locator?: Locator,
    options?: StepOptions,
  ) => Effect.Effect<void, SceneError>
  /** Picks the option of a `<select>` whose value or text is `option`. */
  readonly select: (
    locator: Locator,
    option: string,
    options?: StepOptions,
  ) => Effect.Effect<void, SceneError>
  /** Goes to `href`, as the address bar would. */
  readonly navigate: (
    href: string,
    options?: StepOptions,
  ) => Effect.Effect<void, SceneError>
  /** Moves the `TestClock` by `duration`, running the timers due, then settles. */
  readonly advance: (
    duration: Duration.Input,
    options?: StepOptions,
  ) => Effect.Effect<void, SceneError>
  /** Waits until nothing is busy, tasks a step let run included. */
  readonly settle: Effect.Effect<void, SceneError>
  readonly expect: (locator: Locator) => Expectation
  /** The URL (`pathname`, search and hash) matches. */
  readonly expectUrl: (match: TextMatch) => Effect.Effect<void, SceneError>
  /**
   * The last event log entry of `kind` whose name matches and whose detail
   * holds `detail` (a deep partial match).
   */
  readonly expectLog: (
    kind: Kind,
    match?: { readonly name?: TextMatch; readonly detail?: Json },
  ) => Effect.Effect<Entry, SceneError>
  /**
   * Runs `step` expecting a failure whose report matches `match` (its
   * `SIGIL_*` code, a defect's message): the step fails when none happens,
   * and on any other.
   */
  readonly expectFailure: (
    match: TextMatch,
  ) => <A, E, R>(
    step: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | SceneError, R>
  /** The event log so far. */
  readonly entries: () => ReadonlyArray<Entry>
  /**
   * Runs `effect` with the app's services, as the app would, settling until
   * it ends: `scene.run(Replay.use((replay) => replay.back))`.
   */
  readonly run: <A, E>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | SceneError>
}

/** What the scene provides: the app's history (in memory), its event log and its `Reactivity`. */
export type Provided = History | Reactivity.Reactivity | Scope.Scope

export interface Options<L extends ReadonlyArray<Layer.Any>> {
  /** The URL the history starts at; `/` by default. */
  readonly url?: string
  /**
   * The app's services, each built on top of what the scene provides and the
   * layers before it: `[Notes.layer, Router.layer({ root, pages })]`.
   */
  readonly layers?: L
  /** How long, in real time, settling waits for work outside Effect (a Promise) before failing; 2 s by default. */
  readonly timeout?: Duration.Input
}

type LayersOut<L extends ReadonlyArray<Layer.Any>> = Layer.Success<L[number]>
/** What the layers need that neither the scene nor a layer before them provides. */
type Missing<L extends ReadonlyArray<Layer.Any>, Have> = L extends readonly [
  infer Head extends Layer.Any,
  ...infer Tail extends ReadonlyArray<Layer.Any>,
]
  ? | Exclude<Layer.Services<Head>, Have>
    | Missing<Tail, Have | Layer.Success<Head>>
  : never
type LayersError<L extends ReadonlyArray<Layer.Any>> = Layer.Error<L[number]>

/** At most this much `TestClock` time passes in one settle. */
const maxAdvance = Duration.toMillis(Duration.hours(1))

const macrotask = Effect.callback<void>((resume) => {
  const id = setImmediate(() => resume(Effect.void))
  return Effect.sync(() => clearImmediate(id))
})

const fail = (message: string) => Effect.fail(new SceneError({ message }))

const normalize = (text: string) => text.replace(/\s+/g, " ").trim()

const matches = (match: TextMatch, text: string) =>
  typeof match === "string"
    ? normalize(text) === normalize(match)
    : match.test(normalize(text))

/** `value` as JSON, to show in a message. */
const quote = (value: unknown): string => JSON.stringify(value) ?? String(value)

const show = (match: TextMatch) =>
  typeof match === "string" ? quote(match) : String(match)

/** Whether `actual` holds everything `expected` has. */
const holds = (actual: unknown, expected: unknown): boolean => {
  if (expected === null || typeof expected !== "object")
    return Object.is(actual, expected)
  if (actual === null || typeof actual !== "object") return false
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, i) => holds(actual[i], item))
    )
  return Object.entries(expected).every(([key, value]) =>
    holds((actual as Record<string, unknown>)[key], value),
  )
}

/** The message of a log call: its arguments, a Cause printed. */
const messageOf = (message: unknown): string =>
  (Array.isArray(message) ? message : [message])
    .map((part) =>
      Cause.isCause(part)
        ? Cause.pretty(part)
        : part instanceof Error
          ? (part.stack ?? part.message)
          : typeof part === "string"
            ? part
            : JSON.stringify(part),
    )
    .join("\n")

/** A Scheduler that counts the tasks it runs and those still queued. */
const counting = (parent: Scheduler.Scheduler) => {
  const counts = { queued: 0, ran: 0 }
  const scheduler: Scheduler.Scheduler = {
    executionMode: parent.executionMode,
    shouldYield: (fiber) => parent.shouldYield(fiber),
    makeDispatcher: () => {
      const dispatcher = parent.makeDispatcher()
      return {
        scheduleTask: (task, priority) => {
          counts.queued++
          dispatcher.scheduleTask(() => {
            counts.queued--
            counts.ran++
            task()
          }, priority)
        },
        flush: () => dispatcher.flush(),
      }
    },
  }
  return { scheduler, counts }
}

interface Task {
  readonly actor: string
  readonly state: string
}

/**
 * Renders `app` (a view, or a Layer that renders the app itself) for the
 * test's Scope: `yield* Scene.make(RouterView(), { url: "/notes", layers:
 * [Router.layer({ root, pages }), Notes.layer] })`. The scene provides an
 * in-memory `History` at `url`, an `EventLog` and a `Reactivity`, beneath
 * `layers`. It needs the `TestClock` of `it.effect`.
 */
export function make<E, R, const L extends ReadonlyArray<Layer.Any> = []>(
  app: Layer.Layer<never, E, R>,
  options?: Options<L>,
): Effect.Effect<
  Scene<Provided | LayersOut<L>>,
  E | LayersError<L> | SceneError,
  Scope.Scope | Missing<L, Provided> | Exclude<R, Provided | LayersOut<L>>
>
export function make<
  C extends Child,
  const L extends ReadonlyArray<Layer.Any> = [],
>(
  app: C,
  options?: Options<L>,
): Effect.Effect<
  Scene<Provided | LayersOut<L>>,
  LayersError<L> | SceneError,
  | Scope.Scope
  | Missing<L, Provided>
  | Exclude<ServicesOf<C>, Provided | LayersOut<L>>
>
export function make(
  app: Child | Layer.Layer<never, unknown, unknown>,
  options: Options<ReadonlyArray<Layer.Any>> = {},
): Effect.Effect<Scene<unknown>, unknown, unknown> {
  return Effect.gen(function* () {
    const clock = (yield* Clock.Clock) as TestClock.TestClock
    if (typeof clock.stateUnsafe !== "function")
      return yield* Effect.die(
        new Error(
          "Scene.make needs the TestClock: run the test with it.effect from @effect/vitest.",
        ),
      )
    const timeout = Duration.toMillis(
      Duration.fromInputUnsafe(options.timeout ?? "2 seconds"),
    )
    const scope = yield* Scope.Scope
    const { scheduler, counts } = counting(yield* Scheduler.Scheduler)

    // Failures, from every source, until a settle reports them.
    let failures: Array<string> = []
    /** Defects seen since the last check: one defect ends every fiber it goes through. */
    let reported = new WeakSet<object>()
    const failed = (text: string, defect?: unknown) => {
      if (typeof defect === "object" && defect !== null) {
        if (reported.has(defect)) return
        reported.add(defect)
      }
      failures.push(text)
    }
    /** The fiber that forked each one. */
    const parents = new WeakMap<
      Fiber.Fiber<unknown, unknown>,
      Fiber.Fiber<unknown, unknown>
    >()
    const supervisor: Supervisor.Supervisor = {
      onStart: (fiber, parent) => {
        if (parent !== undefined) parents.set(fiber, parent)
      },
      onEnd: (fiber, exit) => {
        if (Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause)) return
        const defects = exit.cause.reasons.filter(Cause.isDieReason)
        if (defects.length > 0) {
          for (const reason of defects)
            failed(`a defect: ${Cause.pretty(exit.cause)}`, reason.defect)
          return
        }
        // A typed failure whose parent is gone, so nobody joins it: a fiber a component forked into its Scope.
        if (parents.get(fiber)?.pollUnsafe() !== undefined)
          for (const reason of exit.cause.reasons.filter(Cause.isFailReason))
            failed(
              `a typed failure nobody handles: ${Cause.pretty(exit.cause)}`,
              reason.error,
            )
      },
      onBlock: () => {},
      onUnblock: () => {},
    }
    const logger = Logger.make(({ logLevel, message, fiber }) => {
      if (logLevel !== "Error" && logLevel !== "Fatal") return
      const code = fiber.getRef(References.CurrentLogAnnotations)["sigil.code"]
      failed(
        `an ${logLevel.toLowerCase()} log${code === undefined ? "" : ` (${String(code)})`}: ${messageOf(message)}`,
      )
    })

    // The machines: tasks running, by actor; actor names from the event log.
    const tasks = new Map<string, Task>()
    const names = new Map<string, string>()
    let spawning: string | undefined
    const inspector = Inspector.of({
      onInspect: (event) => {
        const key = event.actorId
        switch (event.type) {
          case "@machine.spawn":
            spawning = event.actorId
            return
          case "@machine.task":
            if (event.phase === "start")
              tasks.set(`${key}/${event.state._tag}/${event.taskName ?? ""}`, {
                actor: event.actorId,
                state: event.state._tag,
              })
            else
              tasks.delete(`${key}/${event.state._tag}/${event.taskName ?? ""}`)
            return
          case "@machine.error":
            failed(
              `machine ${names.get(event.actorId) ?? event.actorId} failed in ${event.phase} (state ${event.state._tag}, event ${event.event._tag}): ${event.error}`,
            )
            return
          case "@machine.stop":
            for (const [id, task] of tasks)
              if (task.actor === event.actorId) tasks.delete(id)
            return
          default:
            return
        }
      },
    })
    const nameOf = (actor: string) => names.get(actor) ?? actor

    // Work the router and resources report.
    const probes = new Set<() => Busy | undefined>()
    const work = {
      watch: (probe: () => Busy | undefined) => {
        probes.add(probe)
        return () => {
          probes.delete(probe)
        }
      },
    }

    const log = eventLogLayer()
    const base = Layer.mergeAll(
      History.layerMemory(options.url ?? "/"),
      log,
      Reactivity.layer,
      Layer.succeed(Inspector, inspector),
      Layer.succeed(Work, work),
    )
    const layers = (options.layers ?? []) as ReadonlyArray<
      Layer.Layer<never, never, never>
    >
    const services = layers.reduce<Layer.Layer<never>>(
      (built, layer) => Layer.provideMerge(layer, built),
      base as Layer.Layer<never>,
    ) as unknown as Layer.Layer<History, never, never>

    const existing = yield* Supervisor.Supervisor
    const instrument = <A, E, R>(self: Effect.Effect<A, E, R>) =>
      self.pipe(
        Effect.withLogger(logger),
        Effect.provideService(Scheduler.Scheduler, scheduler),
        Effect.provideService(
          Supervisor.Supervisor,
          existing === undefined
            ? supervisor
            : Supervisor.combine(existing, supervisor),
        ),
      )

    const context = yield* instrument(Layer.buildWithScope(services, scope))
    const history = Context.get(context, History)
    const eventLog = Context.get(context, EventLog)
    const unsubscribe = eventLog.subscribe((entry) => {
      if (
        entry.kind === "actor" &&
        spawning !== undefined &&
        (entry.detail as { readonly phase?: unknown } | null)?.phase === "start"
      ) {
        names.set(spawning, entry.name)
        spawning = undefined
      }
    })
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))

    // A listener that throws is reported on the window.
    const onError = (event: ErrorEvent) =>
      failed(`a listener threw: ${messageOf(event.error ?? event.message)}`)
    window.addEventListener("error", onError)
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => window.removeEventListener("error", onError)),
    )

    let mutations = 0
    const observer = new MutationObserver((records) => {
      mutations += records.length
    })
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => observer.disconnect()))

    let root: HTMLElement
    if (Layer.isLayer(app)) {
      root = document.body
      yield* instrument(
        Layer.buildWithScope(
          (app as unknown as Layer.Layer<never, never, never>).pipe(
            Layer.provide(Layer.succeedContext(context)),
          ),
          scope,
        ),
      )
    } else {
      const container = document.createElement("div")
      document.body.append(container)
      yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
      root = container
      yield* instrument(
        render(app as Child, container).pipe(
          Effect.provide(context as Context.Context<never>),
        ) as Effect.Effect<void, never, Scope.Scope>,
      )
    }

    /** Tasks a step let run, by key, until they end or `settle` waits for them. */
    const allowed = new Set<string>()

    const busy = (running: ReadonlyArray<string>): ReadonlyArray<Busy> => {
      const out: Array<Busy> = []
      for (const probe of probes) {
        const found = probe()
        if (found !== undefined) out.push(found)
      }
      for (const id of allowed) if (!tasks.has(id)) allowed.delete(id)
      for (const [id, task] of tasks) {
        if (allowed.has(id) || running.includes(nameOf(task.actor))) continue
        out.push({
          what: `the task of machine ${nameOf(task.actor)} in state ${task.state}`,
        })
      }
      return out
    }

    /** Runs what is scheduled; while something is busy, moves the TestClock to its next timer. */
    const drain = Effect.fnUntraced(function* (running: ReadonlyArray<string>) {
      let advanced = 0
      let quiet = 0
      let waitedSince: number | undefined
      let seen = -1
      for (;;) {
        yield* macrotask
        const progress = counts.ran + mutations
        if (counts.queued > 0 || progress !== seen) {
          seen = progress
          quiet = 0
          waitedSince = undefined
          continue
        }
        quiet++
        const left = busy(running)
        if (left.length === 0) return
        const sleeps = clock.stateUnsafe().sleeps
        if (
          left.every((item) => item.outside !== true) &&
          sleeps.length > 0 &&
          quiet >= 2
        ) {
          const now = clock.currentTimeMillisUnsafe()
          const next = sleeps[0]![0]
          advanced += next - now
          if (advanced > maxAdvance)
            return yield* fail(
              `The scene did not settle within ${Duration.format(Duration.millis(maxAdvance))} of TestClock time. Still busy:\n${left.map((item) => `  - ${item.what}`).join("\n")}`,
            )
          yield* clock.setTime(next)
          quiet = 0
          continue
        }
        waitedSince ??= performance.now()
        if (performance.now() - waitedSince > timeout)
          return yield* fail(
            `The scene did not settle: nothing ran for ${Duration.format(Duration.millis(timeout))}${sleeps.length === 0 ? " and no timer is set" : " while waiting on work outside Effect"}. Still busy:\n${left.map((item) => `  - ${item.what}${item.outside === true ? " (outside Effect)" : ""}`).join("\n")}`,
          )
      }
    })

    /** Failures a running `expectFailure` takes, with whether each was seen. */
    let expected: Array<{ match: TextMatch; seen: boolean }> = []

    const check = Effect.suspend(() => {
      const left = failures.filter((failure) => {
        const taker = expected.find((e) =>
          typeof e.match === "string"
            ? failure.includes(e.match)
            : e.match.test(failure),
        )
        if (taker === undefined) return true
        taker.seen = true
        return false
      })
      failures = []
      reported = new WeakSet()
      return left.length === 0
        ? Effect.void
        : fail(
            `The app failed:\n${left.map((failure) => `  - ${failure.replaceAll("\n", "\n    ")}`).join("\n")}`,
          )
    })

    const settleFor = (running: ReadonlyArray<string>) =>
      Effect.andThen(drain(running), check)

    /** Remembers the tasks of `running` machines still going, so later settles do not wait for them. */
    const allow = (running: ReadonlyArray<string>) =>
      Effect.sync(() => {
        for (const [id, task] of tasks)
          if (running.includes(nameOf(task.actor))) allowed.add(id)
      })

    /** Runs a user action: a listener that throws is reported, as a browser does, not thrown to the test. */
    const user = (act: () => void) =>
      Effect.sync(() => {
        try {
          act()
        } catch (error) {
          failed(`a listener threw: ${messageOf(error)}`, error)
        }
      })

    const step = (
      options: StepOptions | undefined,
      act: Effect.Effect<void, SceneError>,
    ) => {
      const running = options?.running ?? []
      return settleFor([]).pipe(
        Effect.andThen(act),
        Effect.andThen(settleFor(running)),
        Effect.andThen(allow(running)),
      )
    }

    const candidates = (elements: ReadonlyArray<Element>) =>
      elements.length === 0
        ? ""
        : `:\n${elements.map((element) => `  - ${describe(element)}`).join("\n")}`

    const all = (locator: Locator) =>
      Effect.try({
        try: () => locator.all(root),
        catch: (error) =>
          new SceneError({
            message: error instanceof Error ? error.message : String(error),
          }),
      })

    /** The one element `locator` matches. */
    const one = (locator: Locator) =>
      Effect.flatMap(all(locator), (found) =>
        found.length === 1
          ? Effect.succeed(found[0] as HTMLElement)
          : fail(
              found.length === 0
                ? `${locator.description} matched no element. The page shows:\n${outline(root)}`
                : `${locator.description} matched ${found.length} elements${candidates(found)}`,
            ),
      )

    const actionable = (locator: Locator) =>
      one(locator).pipe(
        Effect.filterOrElse(
          (element) => !disabled(element),
          (element) =>
            fail(`${locator.description} is disabled: ${describe(element)}`),
        ),
      )

    const settle = Effect.suspend(() => {
      allowed.clear()
      return settleFor([])
    })

    const expectOne =
      (locator: Locator) =>
      (test: (element: HTMLElement) => string | undefined) =>
        settleFor([]).pipe(
          Effect.andThen(one(locator)),
          Effect.flatMap((element) => {
            const problem = test(element)
            return problem === undefined
              ? Effect.void
              : fail(`${locator.description} ${problem}: ${describe(element)}`)
          }),
        )

    const scene: Scene<unknown> = {
      root,
      click: (locator, options) =>
        step(
          options,
          Effect.flatMap(actionable(locator), (element) =>
            user(() => click(element)),
          ),
        ),
      type: (locator, text, options) =>
        step(
          options,
          Effect.flatMap(actionable(locator), (element) =>
            user(() => type(element, text)),
          ),
        ),
      press: (key, locator, options) =>
        step(
          options,
          Effect.flatMap(
            locator === undefined
              ? Effect.succeed(
                  (document.activeElement as HTMLElement | null) ??
                    document.body,
                )
              : actionable(locator),
            (element) => user(() => press(element, key)),
          ),
        ),
      select: (locator, option, options) =>
        step(
          options,
          Effect.flatMap(actionable(locator), (element) =>
            element instanceof HTMLSelectElement
              ? pick(element, option)
                ? Effect.void
                : fail(
                    `${locator.description} has no option ${JSON.stringify(option)}; it has ${Array.from(element.options, (o) => JSON.stringify(o.value)).join(", ")}`,
                  )
              : fail(
                  `${locator.description} is not a <select>: ${describe(element)}`,
                ),
          ),
        ),
      navigate: (href, options) =>
        step(
          options,
          Effect.sync(() => history.push(href)),
        ),
      advance: (duration, options) => step(options, clock.adjust(duration)),
      settle,
      expect: (locator) => {
        const expectThat = expectOne(locator)
        return {
          toHaveText: (match) =>
            expectThat((element) => {
              const text = shown(element)
              return matches(match, text)
                ? undefined
                : `has text ${JSON.stringify(text)}, not ${show(match)}`
            }),
          toHaveTexts: (expected) =>
            settleFor([]).pipe(
              Effect.andThen(all(locator)),
              Effect.flatMap((found) => {
                const texts = found.map(shown)
                return texts.length === expected.length &&
                  expected.every((match, i) => matches(match, texts[i]!))
                  ? Effect.void
                  : fail(
                      `${locator.description} has texts ${JSON.stringify(texts)}, not [${expected.map(show).join(", ")}]`,
                    )
              }),
            ),
          toBeVisible: expectThat((element) =>
            isVisible(element) ? undefined : "is hidden",
          ),
          toBeHidden: settleFor([]).pipe(
            Effect.andThen(all(locator)),
            Effect.flatMap((found) => {
              const visible = found.filter(isVisible)
              return visible.length === 0
                ? Effect.void
                : fail(`${locator.description} is shown${candidates(visible)}`)
            }),
          ),
          toBeDisabled: expectThat((element) =>
            disabled(element) ? undefined : "is enabled",
          ),
          toBeEnabled: expectThat((element) =>
            disabled(element) ? "is disabled" : undefined,
          ),
          toHaveValue: (value) =>
            expectThat((element) => {
              const actual = (element as HTMLInputElement).value
              return actual === value
                ? undefined
                : `has value ${JSON.stringify(actual)}, not ${JSON.stringify(value)}`
            }),
          toBeFocused: expectThat((element) =>
            document.activeElement === element
              ? undefined
              : `is not focused (${document.activeElement === null ? "nothing is" : describe(document.activeElement)})`,
          ),
          toHaveAttribute: (name, value) =>
            expectThat((element) => {
              const actual = element.getAttribute(name)
              return actual === value
                ? undefined
                : `has ${name}=${JSON.stringify(actual)}, not ${JSON.stringify(value)}`
            }),
        }
      },
      expectUrl: (match) =>
        settleFor([]).pipe(
          Effect.andThen(
            Effect.suspend(() => {
              const href = history.location().href
              return matches(match, href)
                ? Effect.void
                : fail(`The URL is ${quote(href)}, not ${show(match)}`)
            }),
          ),
        ),
      expectLog: (kind, match = {}) =>
        settleFor([]).pipe(
          Effect.andThen(
            Effect.suspend(() => {
              const ofKind = eventLog
                .entries()
                .filter((entry) => entry.kind === kind)
              const found = ofKind.findLast(
                (entry) =>
                  (match.name === undefined ||
                    matches(match.name, entry.name)) &&
                  (match.detail === undefined ||
                    holds(entry.detail, match.detail)),
              )
              return found !== undefined
                ? Effect.succeed(found)
                : fail(
                    `No ${kind} entry${match.name === undefined ? "" : ` named ${show(match.name)}`}${match.detail === undefined ? "" : ` with ${quote(match.detail)}`} in the event log. Its ${kind} entries:\n${ofKind.length === 0 ? "  (none)" : ofKind.map((entry) => `  - ${entry.name} ${quote(entry.detail)}`).join("\n")}`,
                  )
            }),
          ),
        ),
      expectFailure: (match) => (self) =>
        Effect.suspend(() => {
          const expectation = { match, seen: false }
          expected = [...expected, expectation]
          return self.pipe(
            Effect.ensuring(
              Effect.sync(() => {
                expected = expected.filter((e) => e !== expectation)
              }),
            ),
            Effect.tap(() =>
              expectation.seen
                ? Effect.void
                : fail(
                    `Expected a failure matching ${show(match)}; there was none.`,
                  ),
            ),
          )
        }),
      entries: () => eventLog.entries(),
      run: Effect.fnUntraced(function* <A, E>(
        effect: Effect.Effect<A, E, unknown>,
      ) {
        yield* settleFor([])
        const fiber = yield* instrument(
          Effect.forkIn(
            effect.pipe(Effect.provide(context as Context.Context<unknown>)),
            scope,
          ),
        )
        const unwatch = work.watch(() =>
          fiber.pollUnsafe() === undefined
            ? { what: "the effect given to scene.run" }
            : undefined,
        )
        yield* Effect.ensuring(settleFor([]), Effect.sync(unwatch))
        return yield* Fiber.join(fiber)
      }),
    }
    yield* settleFor([])
    return scene
  })
}

const disabled = (element: Element): boolean =>
  (element as HTMLButtonElement).disabled === true ||
  element.getAttribute("aria-disabled") === "true" ||
  element.closest("fieldset[disabled]") !== null

const shown = (element: Element): string => {
  if (!isVisible(element)) return ""
  const walk = (node: Node): string =>
    node.nodeType === 3
      ? (node.textContent ?? "")
      : node.nodeType === 1 && isVisible(node as Element)
        ? Array.from(node.childNodes, walk).join("")
        : ""
  return normalize(walk(element))
}

/** The shown elements with a role or text, one per line, to say what the page has when nothing matched. */
const outline = (root: Element): string => {
  const lines: Array<string> = []
  for (const element of Array.from(root.querySelectorAll("*"))) {
    if (!isVisible(element)) continue
    const line = describe(element)
    if (/ role=/.test(line)) lines.push(`  - ${line}`)
    if (lines.length >= 40) {
      lines.push("  …")
      break
    }
  }
  return lines.length === 0 ? "  (nothing with a role)" : lines.join("\n")
}

const focusable = (element: Element) =>
  element instanceof HTMLElement &&
  !disabled(element) &&
  isVisible(element) &&
  (element.tabIndex >= 0 ||
    element.hasAttribute("tabindex") ||
    ["a", "button", "input", "select", "textarea"].includes(element.localName))

const pointer = (element: Element, type: string) =>
  element.dispatchEvent(
    new (typeof PointerEvent === "function" ? PointerEvent : MouseEvent)(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 0,
    }),
  )

const mouse = (element: Element, type: string) =>
  element.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 0,
    }),
  )

const click = (element: HTMLElement) => {
  pointer(element, "pointerdown")
  mouse(element, "mousedown")
  const target = element.closest<HTMLElement>(
    "a[href],button,input,select,textarea,[tabindex]",
  )
  if (target !== null && focusable(target)) target.focus()
  pointer(element, "pointerup")
  mouse(element, "mouseup")
  element.click()
}

const keyboard = (
  element: Element,
  type: string,
  key: string,
  modifiers: Modifiers,
) =>
  element.dispatchEvent(
    new KeyboardEvent(type, {
      key,
      bubbles: true,
      cancelable: true,
      composed: true,
      ...modifiers,
    }),
  )

interface Modifiers {
  readonly shiftKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
}

const type = (element: HTMLElement, text: string) => {
  element.focus()
  const field = element as HTMLInputElement
  const none: Modifiers = {
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
  }
  if (field.value !== "") {
    field.value = ""
    element.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "deleteContentBackward",
      }),
    )
  }
  for (const char of text) {
    if (keyboard(element, "keydown", char, none)) {
      field.value = field.value + char
      element.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          data: char,
          inputType: "insertText",
        }),
      )
    }
    keyboard(element, "keyup", char, none)
  }
  element.dispatchEvent(new Event("change", { bubbles: true }))
}

const press = (element: HTMLElement, chord: string) => {
  const parts = chord.split("+")
  const key = parts.pop()!
  const modifiers: Modifiers = {
    shiftKey: parts.includes("Shift"),
    ctrlKey: parts.includes("Control"),
    altKey: parts.includes("Alt"),
    metaKey: parts.includes("Meta"),
  }
  if (element !== document.activeElement && focusable(element)) element.focus()
  const proceed = keyboard(element, "keydown", key, modifiers)
  if (proceed) {
    const activates =
      element.localName === "button" ||
      (element.localName === "a" && element.hasAttribute("href")) ||
      element.getAttribute("role") === "button" ||
      element.getAttribute("role") === "tab"
    if (key === "Enter" && activates) element.click()
    else if (key === "Enter" && element instanceof HTMLInputElement)
      element.form?.requestSubmit()
    else if (key === "Tab") {
      const order = Array.from(document.querySelectorAll("*")).filter(
        (el) => focusable(el) && (el as HTMLElement).tabIndex >= 0,
      ) as Array<HTMLElement>
      const at = order.indexOf(element)
      const next = modifiers.shiftKey
        ? order[at <= 0 ? order.length - 1 : at - 1]
        : order[at + 1 >= order.length ? 0 : at + 1]
      next?.focus()
    }
  }
  const up = keyboard(element, "keyup", key, modifiers)
  if (proceed && up && key === " " && element.localName === "button")
    element.click()
}

const pick = (element: HTMLSelectElement, option: string): boolean => {
  const found = Array.from(element.options).find(
    (o) => o.value === option || normalize(o.text) === normalize(option),
  )
  if (found === undefined) return false
  element.value = found.value
  element.dispatchEvent(new Event("input", { bubbles: true }))
  element.dispatchEvent(new Event("change", { bubbles: true }))
  return true
}
