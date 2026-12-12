// An app creates its own writable state: `sigil/signal` has no `signal` (TS2305); state lives in a machine.
import { signal } from "sigil/signal"

export const count = signal(0)
