import type { Json } from "../log/log.ts"
import { app, layerSocket, make, type Port as Declared } from "./port.ts"

export type {
  AnyPort,
  Connected,
  Handles,
  Listener,
  PortHandle,
} from "./port.ts"

/** A port named `Name`: `In` comes in (encoded `InE`), `Out` goes out (encoded `OutE`). */
export type Port<
  Name extends string,
  In,
  InE extends Json,
  Out,
  OutE extends Json,
> = Declared<Name, In, InE, Out, OutE>

/**
 * Typed ports: `Port.make({ name, incoming, outgoing })` declares one;
 * `Port.app(...ports)` connects them to JS land and `Port.layerSocket(port)`
 * to an Effect `Socket`.
 */
export const Port = { make, app, layerSocket }
