import { Arbitrary, Effect, type Schema } from "effect"
import { type MachineType, simulate } from "effect-machine"
import { SceneError } from "./scene.ts"

/** A machine with states `S`, events `E` and services `R`, started without input. */
/* eslint-disable typescript/no-explicit-any -- the schema-definition and output slots are invariant (Schema
   brands); effect-machine's own `AnyMachine` uses `any` for them too */
type AnyMachine<
  S extends { readonly _tag: string },
  E extends { readonly _tag: string },
  R,
> = MachineType<S, E, R, any, any, void, any>
/* eslint-enable typescript/no-explicit-any */

export interface CheckOptions extends Arbitrary.CheckOptions {
  /** The longest sequence of events tried; 20 by default. */
  readonly maxLength?: number
}

const quote = (value: unknown): string => JSON.stringify(value) ?? String(value)

/**
 * A property check of a machine: generates sequences of events from its
 * event Schema, runs each through its transitions (`simulate`: no state work
 * runs) and checks that `invariant` holds in every state reached. A sequence
 * that breaks it is shrunk to a short one and reported with its replay token
 * (`{ replay }` runs it again).
 */
export const check = <
  S extends { readonly _tag: string },
  E extends { readonly _tag: string },
  R,
>(
  machine: AnyMachine<S, E, R>,
  invariant: (state: S) => boolean,
  options: CheckOptions = {},
): Effect.Effect<void, SceneError, R> =>
  Effect.gen(function* () {
    const { maxLength = 20, ...checkOptions } = options
    const events = Arbitrary.array(
      Arbitrary.schema(machine.eventSchema as unknown as Schema.Codec<E>),
      { maxLength },
    )
    const result = yield* Arbitrary.checkEffect(
      events,
      (sequence) =>
        Effect.map(simulate(machine, sequence), ({ states }) =>
          states.every(invariant),
        ),
      checkOptions,
    )
    if (result._tag === "Passed") return
    return yield* new SceneError({
      message:
        result._tag === "Falsified"
          ? `The invariant breaks after the events ${quote(result.shrunkInput)} (replay: ${quote(result.replay)})`
          : (Arbitrary.formatCheckFailure(result) ?? result._tag),
    })
  })
