import type { Engine, Engines, Scenario } from "./engine.ts"

/**
 * The page bench/machines.ts drives: `?impl=sigil&scenario=thin` loads one
 * library and exposes `window.bench`. Each measurement runs in a fresh page.
 */

const libraries: Record<string, () => Promise<{ readonly engines: Engines }>> =
  {
    sigil: () => import("./sigil.ts"),
    dunky: () => import("./dunky.ts"),
    xstate: () => import("./xstate.ts"),
    zag: () => import("./zag.ts"),
  }

const query = new URLSearchParams(location.search)
const impl = query.get("impl") ?? "sigil"
const scenario = (query.get("scenario") ?? "thin") as Scenario
const engine: Engine | undefined = (await libraries[impl]!()).engines[scenario]

/** The dialog's `hit` toggles it: sending two leaves it closed, as most dialogs of a page are, having run its Open work once. */
const writes = scenario === "dialog" ? 2 : 1

const held: Array<unknown> = []

const bench = {
  supported: engine !== undefined,
  sync: engine?.observe !== undefined,
  /** Builds a few hundred machines and drops them, so one-time costs (JIT, shapes, shared config) are not counted. */
  warm: () => {
    for (let i = 0; i < 300; i++) {
      const machine = engine!.build()
      for (let w = 0; w < writes; w++) engine!.hit(machine)
    }
  },
  /** Builds `count` live machines, each sent its event (`written`), and holds them. */
  build: (count: number, written: boolean) => {
    for (let i = 0; i < count; i++) {
      const machine = engine!.build()
      if (written) for (let w = 0; w < writes; w++) engine!.hit(machine)
      held.push(machine)
    }
    return held.length
  },
  /**
   * Events per second sent to one machine whose observed field a listener
   * reads, for at least `ms`. Fails when a listener missed an update.
   */
  throughput: (ms: number) => {
    const machine = engine!.build()
    let seen = 0
    engine!.observe!(machine, () => {
      seen++
    })
    for (let i = 0; i < 20_000; i++) engine!.hit(machine)
    seen = 0
    let sent = 0
    const start = performance.now()
    let elapsed = 0
    while (elapsed < ms) {
      for (let i = 0; i < 1000; i++) engine!.hit(machine)
      sent += 1000
      elapsed = performance.now() - start
    }
    if (seen !== sent)
      throw new Error(`${impl} ${scenario}: ${seen} updates for ${sent} events`)
    held.push(machine)
    return (sent / elapsed) * 1000
  },
}

;(window as unknown as { bench: typeof bench }).bench = bench
