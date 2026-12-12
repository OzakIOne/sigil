import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"
import type { Command } from "effect/ui"
import { render as renderDom } from "sigil/dom"
import { type Accessor, fromStream } from "sigil/signal"
import { component, type ServiceFreeChild } from "sigil/render"

/**
 * A sigil island: a fine-grained sigil view mounted on an effect/ui element.
 *
 * The view is built once, when the element is committed, under a fresh sigil owner that gets the
 * component's services. New args arrive through the mount's `changes` Stream, read with `fromStream`
 * (an inbound value, not app state), so only the sigil regions that read them update. `emit` sends
 * values back up: the mount is a stream mount, and `Mount.map` turns each value into a message. The element's Scope closing
 * (unmount) disposes the owner and removes the nodes.
 */
export const make = <
  const Name extends string,
  const In extends Command.ArgsInput,
  A = never,
>(
  name: Name,
  args: In,
  render: (
    args: Accessor<Command.ArgsOf<In>>,
    emit: (value: A) => void,
  ) => ServiceFreeChild,
) =>
  Mount.makeStream(
    name,
    { args } as never,
    (node: HTMLElement, initial: Command.ArgsOf<In>, changes) =>
      Stream.callback<A>((queue) =>
        renderDom(
          component(() =>
            Effect.map(
              fromStream(changes as Stream.Stream<Command.ArgsOf<In>>, initial),
              (current) =>
                render(current, (value) => Queue.offerUnsafe(queue, value)),
            ),
          )(),
          node,
        ),
      ),
  )
