import { assign, createActor, createMachine, fromCallback } from "xstate"
import { type Engine, type Engines, fields, whileOpen } from "./engine.ts"

// eslint-disable-next-line typescript/no-explicit-any -- the four machines differ; the bench treats them alike
type Any = any

/** `actor.subscribe` with a diff of the observed field: the listener fires when it changes. */
const diffed =
  (read: (snapshot: Any) => unknown) =>
  (actor: unknown, listener: (value: unknown) => void) => {
    let last = read((actor as Any).getSnapshot())
    ;(actor as Any).subscribe((snapshot: Any) => {
      const next = read(snapshot)
      if (next !== last) listener((last = next))
    })
  }

const engine = (def: Any, read: (snapshot: Any) => unknown): Engine => ({
  build: () => createActor(def).start(),
  hit: (actor) => (actor as Any).send({ type: "hit" }),
  observe: diffed(read),
})

const counter = (count: number) =>
  engine(
    createMachine({
      context: fields(count),
      on: {
        hit: {
          actions: assign({ f0: ({ context }: Any) => context.f0 + 1 }),
        },
      },
    }),
    (snapshot) => snapshot.context.f0,
  )

export const engines: Engines = {
  thin: counter(2),
  fat: counter(64),
  toggle: engine(
    createMachine({
      context: { on: false },
      on: { hit: { actions: assign({ on: ({ context }) => !context.on }) } },
    }),
    (snapshot) => snapshot.context.on,
  ),
  dialog: engine(
    createMachine({
      initial: "closed",
      states: {
        closed: { on: { hit: "open" } },
        open: {
          on: { hit: "closed", close: "closed" },
          invoke: {
            src: fromCallback(({ sendBack }) =>
              whileOpen(() => sendBack({ type: "close" })),
            ),
          },
        },
      },
    }),
    (snapshot) => snapshot.value,
  ),
}
