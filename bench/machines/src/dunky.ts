import { machine } from "@dunky.dev/state-machine"
import { type Engine, type Engines, fields, whileOpen } from "./engine.ts"

type Ctx = Record<string, number>
// eslint-disable-next-line typescript/no-explicit-any -- the four configs differ; the bench treats them alike
type Any = any

const bump = ({
  context,
  setContext,
}: {
  context: Ctx
  setContext: (patch: Partial<Ctx>) => void
}) => setContext({ f0: context["f0"]! + 1 })

const counter = (count: number): Engine => {
  const config = {
    initial: "idle" as const,
    context: fields(count),
    states: { idle: { on: { hit: { actions: [bump] } } } },
  }
  return {
    build: () => {
      const m = machine(config as Any)
      m.start()
      return m
    },
    hit: (m) => (m as Any).send({ type: "hit" }),
    observe: (m, listener) =>
      (m as Any).select(() => (m as Any).context.f0).subscribe(listener),
  }
}

const toggleConfig = {
  initial: "idle" as const,
  context: { on: false },
  states: {
    idle: {
      on: {
        hit: {
          actions: [
            ({ context, setContext }: Any) => setContext({ on: !context.on }),
          ],
        },
      },
    },
  },
}

const dialogConfig = {
  initial: "closed" as const,
  context: {},
  states: {
    closed: { on: { hit: { target: "open" } } },
    open: {
      on: { hit: { target: "closed" }, close: { target: "closed" } },
      effects: [({ send }: Any) => whileOpen(() => send({ type: "close" }))],
    },
  },
}

export const engines: Engines = {
  thin: counter(2),
  fat: counter(64),
  toggle: {
    build: () => {
      const m = machine(toggleConfig as Any)
      m.start()
      return m
    },
    hit: (m) => (m as Any).send({ type: "hit" }),
    observe: (m, listener) =>
      (m as Any).select(() => (m as Any).context.on).subscribe(listener),
  },
  dialog: {
    build: () => {
      const m = machine(dialogConfig as Any)
      m.start()
      return m
    },
    hit: (m) => (m as Any).send({ type: "hit" }),
    observe: (m, listener) =>
      (m as Any).select(() => (m as Any).state).subscribe(listener),
  },
}
