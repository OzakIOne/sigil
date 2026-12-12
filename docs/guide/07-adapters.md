# Adapters

Views and machines do not depend on each other's renderer, so other frameworks can use them.

| Want                                                        | Package            | Entry point                                                   |
| ----------------------------------------------------------- | ------------------ | ------------------------------------------------------------- |
| JSX instead of `h`                                          | `@sigil/jsx`       | `jsxImportSource: "@sigil/jsx"`; same views, untyped children |
| a terminal UI                                               | `@sigil/terminal`  | `t.box`, `t.text`, `renderTerminal`                           |
| kit machines in React                                       | `@sigil/react`     | `useMachine`, `useSignal`, `normalizeProps`                   |
| kit machines in effect/ui, or a sigil view inside effect/ui | `@sigil/effect-ui` | `MachineBinding.make`, `Island.make`                          |

Each adapter has a write-up in [adapters/](../adapters/README.md) and a runnable app in
[examples/](../../examples).
