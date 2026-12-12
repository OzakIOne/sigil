import { describe, expect, it } from "vitest"
import {
  batch,
  computed,
  onCleanup,
  owner,
  signal,
  watch,
} from "../src/signal/core.ts"

describe("signals", () => {
  it("computes lazily and caches until a source changes", () => {
    const a = signal(1)
    let runs = 0
    const double = computed(() => {
      runs++
      return a() * 2
    })
    expect(runs).toBe(0)
    expect(double()).toBe(2)
    expect(double()).toBe(2)
    expect(runs).toBe(1)
    a.set(2)
    expect(runs).toBe(1)
    expect(double()).toBe(4)
    expect(runs).toBe(2)
  })

  it("runs a diamond once per change, without glitches", () => {
    const a = signal(1)
    const b = computed(() => a() + 1)
    const c = computed(() => a() * 10)
    const seen: Array<string> = []
    owner(() => watch(() => seen.push(`${b()}-${c()}`)))
    a.set(2)
    expect(seen).toEqual(["2-10", "3-20"])
  })

  it("skips watchers whose computed inputs did not change", () => {
    const a = signal(1)
    const parity = computed(() => a() % 2)
    let runs = 0
    owner(() =>
      watch(() => {
        parity()
        runs++
      }),
    )
    a.set(3)
    expect(runs).toBe(1)
    a.set(4)
    expect(runs).toBe(2)
  })

  it("batches writes into one rerun", () => {
    const a = signal(1)
    const b = signal(1)
    let runs = 0
    owner(() =>
      watch(() => {
        a()
        b()
        runs++
      }),
    )
    batch(() => {
      a.set(2)
      b.set(2)
    })
    expect(runs).toBe(2)
  })

  it("cleans up children and cleanups on rerun and dispose", () => {
    const a = signal(1)
    const log: Array<string> = []
    const dispose = owner((dispose) => {
      watch(() => {
        const value = a()
        onCleanup(() => log.push(`cleanup ${value}`))
      })
      return dispose
    })
    a.set(2)
    dispose()
    a.set(3)
    expect(log).toEqual(["cleanup 1", "cleanup 2"])
  })
})
