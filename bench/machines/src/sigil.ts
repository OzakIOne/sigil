import { Dialog } from "@sigil/kit"
import { Effect, Schema, Scope } from "effect"
import {
  type MachineHandle,
  type Tagged,
  useMachine,
  valueMachine,
} from "sigil/machine"
import { watch } from "sigil/signal"
import { type Engine, type Engines, fields } from "./engine.ts"

/**
 * sigil's machines as an app holds them: `useMachine` in a Scope that stays
 * open (a mounted component's), `handle.send.Hit()`, and the observed field
 * read through `handle.select` in a `watch` (what a view binding does).
 */

/** The Scope every machine of the page lives in, like a mounted component's. */
const scope = Scope.makeUnsafe()

type Handle = MachineHandle<Tagged, Tagged> & {
  readonly send: { readonly Hit: () => void }
}

const engine = (
  spawn: () => Effect.Effect<unknown, never, Scope.Scope>,
  read: (state: never) => unknown,
): Engine => ({
  build: () => Effect.runSync(Scope.provide(spawn(), scope)),
  hit: (handle) => (handle as Handle).send.Hit(),
  observe: (handle, listener) => {
    const value = (handle as Handle).select(read as (state: Tagged) => unknown)
    let first = true
    watch(() => {
      const next = value()
      if (first) first = false
      else listener(next)
    })
  },
})

const record = (count: number) => {
  const schema = Schema.Struct(
    Object.fromEntries(
      Object.keys(fields(count)).map((key) => [key, Schema.Number]),
    ),
  )
  const machine = valueMachine({
    name: "record",
    schema,
    initial: fields(count),
    events: { Hit: {} },
    on: { Hit: (value) => ({ ...value, f0: value["f0"]! + 1 }) },
  })
  return engine(
    () => useMachine(machine),
    // A value machine's `select` reads its value.
    (value: Record<string, number>) => value["f0"],
  )
}

const toggle = valueMachine({
  name: "toggle",
  schema: Schema.Boolean,
  initial: false,
  events: { Hit: {} },
  on: { Hit: (on) => !on },
})

// The kit's dialog: its Open state owns the focus, dismissal and trap work.
const dialogSetup = Dialog.setup({ modal: false })
// The kit names its toggle `Toggle`; the bench sends `Hit` to every machine.
const dialog = (
  handle: MachineHandle<Dialog.DialogState, Dialog.DialogEvent>,
) => ({
  select: handle.select.bind(handle),
  send: { Hit: handle.send.Toggle },
})

export const engines: Engines = {
  thin: record(2),
  fat: record(64),
  toggle: engine(
    () => useMachine(toggle),
    (value: boolean) => value,
  ),
  dialog: engine(
    () => Effect.map(useMachine(Dialog.machine, dialogSetup), dialog),
    (state: Tagged) => state._tag,
  ),
}
