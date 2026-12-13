import type { Json } from "../instrumentation/instrumentation.ts"
import { Status as StatusSchema } from "./connection.ts"
import {
  app,
  layerEventSource,
  layerSocket,
  make,
  type Port as Declared,
} from "./port.ts"
import { serve } from "./serve.ts"

export type {
  AnyPort,
  Connected,
  EventSourceOptions,
  Handles,
  Listener,
  PortHandle,
  ReconnectOptions,
} from "./port.ts"
export type { ServeOptions } from "./serve.ts"

export type { Status } from "./connection.ts"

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
 * `Port.app(...ports)` connects them to JS land, `Port.layerSocket(port)`
 * to an Effect `Socket` and `Port.layerEventSource(port, url)` to
 * server-sent events, which the server sends with `Port.serve(port, …)`.
 * `Port.Status` is the Schema of a connection's status
 * (`port.status(self, toEvent)`).
 */
export const Port = {
  make,
  app,
  layerSocket,
  layerEventSource,
  serve,
  Status: StatusSchema,
}
