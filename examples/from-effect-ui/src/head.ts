import { type Accessor, watch } from "sigil/signal"

/**
 * The document title while the calling component is shown. effect/ui
 * declares it with a component's `head: ({ model }) => [Head.title(…)]`;
 * sigil's titles belong to routes (`meta`), which do not see a machine's
 * state, so a component that titles the page from its state watches it.
 * Must be called while the component's view is built.
 */
export const useTitle = (title: Accessor<string>): void =>
  void watch(() => {
    document.title = title()
  })
