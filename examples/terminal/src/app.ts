import { Effect, Random, Schedule, Schema, Stream } from "effect"
import { Event, Machine, State } from "effect-machine"
import { box, text } from "@sigil/design/terminal"
import { Tabs } from "@sigil/kit"
import { type KeyPress, t } from "@sigil/terminal"
import { type Senders, useMachine } from "sigil/machine"
import { component, For } from "sigil/render"
import { fromStream, selector } from "sigil/signal"

export const panels = ["Overview", "CPU", "Todos"] as const

const bars = "▁▂▃▄▅▆▇█"
const wave = Array.from({ length: 40 }, (_, i) =>
  Math.round(50 + 40 * Math.sin(i / 3)),
)

/** The same design vocabulary and tokens as the web examples, lowered to cells and ANSI colors. */
const frame = box({
  $frame: { border: "$cyan-400", corners: "md", padX: "sm" },
})
const panel = box({ $frame: { corners: "none", padX: "sm" } })
const row = box({ $layout: { flow: "stackX", gap: "sm" } })
const ok = text({ $text: { color: "$green-400" } })
const warm = text({ $text: { color: "$amber-400" } })
const strong = text({ $text: { weight: "strong" } })

const Todo = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Boolean,
})
const TodosState = State({
  Shown: { todos: Schema.Array(Todo), selected: Schema.Number },
})
const TodosEvent = Event({
  Move: { by: Schema.Number },
  Toggle: {},
  Add: {},
  Delete: {},
})
type Shown = typeof TodosState.Type

const indexOf = (state: Shown) =>
  state.todos.findIndex((todo) => todo.id === state.selected)
const at = (state: Shown, index: number) =>
  state.todos[Math.min(state.todos.length - 1, Math.max(0, index))]?.id ??
  state.selected

/** The Todos panel: the list and the selection are one machine's state. */
const todosMachine = Machine.make({
  state: TodosState,
  event: TodosEvent,
  initial: TodosState.Shown({
    todos: ["Port the renderer", "Paint with ANSI", "Ship the demo"].map(
      (title, i) => ({ id: i + 1, title, done: i === 0 }),
    ),
    selected: 1,
  }),
})
  .on(TodosState.Shown, TodosEvent.Move, ({ state, event }) =>
    TodosState.Shown.with(state, {
      selected: at(state, indexOf(state) + event.by),
    }),
  )
  .on(TodosState.Shown, TodosEvent.Toggle, ({ state }) =>
    TodosState.Shown.with(state, {
      todos: state.todos.map((todo) =>
        todo.id === state.selected ? { ...todo, done: !todo.done } : todo,
      ),
    }),
  )
  .on(TodosState.Shown, TodosEvent.Add, ({ state }) => {
    const id = Math.max(0, ...state.todos.map((todo) => todo.id)) + 1
    return TodosState.Shown({
      todos: [...state.todos, { id, title: `Todo #${id}`, done: false }],
      selected: id,
    })
  })
  .on(TodosState.Shown, TodosEvent.Delete, ({ state }) => {
    if (state.todos.length === 1) return state
    const index = indexOf(state)
    const todos = state.todos.filter((todo) => todo.id !== state.selected)
    return TodosState.Shown({
      todos,
      selected: todos[Math.min(index, todos.length - 1)]!.id,
    })
  })

const todoKeys: Record<
  string,
  (send: Senders<typeof TodosEvent.Type>) => void
> = {
  ArrowUp: (send) => send.Move({ by: -1 }),
  ArrowDown: (send) => send.Move({ by: 1 }),
  " ": (send) => send.Toggle(),
  a: (send) => send.Add(),
  d: (send) => send.Delete(),
}

/**
 * The same `Tabs.machine` and `Tabs.connect` the DOM kit uses. Each tab label
 * is bound to `api.trigger` and the label row to `api.list`: the terminal
 * host focuses the selected tab, and its arrow keys reach the list's `onKey`.
 * `api.content` is bound to each panel box, so its `hidden` decides what is
 * painted. The Todos keys are the app's own, read from stdin.
 */
export const App = component(
  (props: { readonly keys: Stream.Stream<KeyPress> }) =>
    Effect.gen(function* () {
      const setup = Tabs.setup({ values: panels })
      const tabs = yield* useMachine(Tabs.machine, setup)
      const api = Tabs.connect(tabs, setup)
      const uptime = yield* fromStream(
        Stream.fromSchedule(Schedule.spaced("1 second")),
        0,
      )
      const cpu = yield* fromStream(
        Stream.fromSchedule(Schedule.spaced("250 millis")).pipe(
          Stream.mapEffect(() => Random.nextIntBetween(0, 100)),
          Stream.scan(
            () => wave,
            (history, load) => [...history.slice(1), load],
          ),
        ),
        wave,
      )
      const list = yield* useMachine(todosMachine, { name: "todos" })
      const todos = list.project((s) => s.todos)
      const selected = selector(list.select((s) => s.selected))
      yield* Effect.forkScoped(
        Stream.runForEach(props.keys, (key) =>
          Effect.sync(() => {
            const act = todoKeys[key.key]
            if (api.value() === "Todos" && act !== undefined) act(list.send)
          }),
        ),
      )
      return t.box(
        { ...frame, title: "sigil · terminal" },
        t.box(
          { ...row, bind: api.list },
          ...panels.map((panel) =>
            t.text(
              {
                bind: api.trigger(panel),
                inverse: () => api.value() === panel,
                bold: () => api.value() === panel,
              },
              ` ${panel} `,
            ),
          ),
          t.spacer(),
          t.text({ dim: true }, "←/→ tabs  q quit"),
        ),
        t.box(
          { ...panel, bind: api.content("Overview"), title: "Overview" },
          t.text(
            "Views are host-independent: this is the in-memory tree host,",
          ),
          t.text("painted to ANSI lines. The tabs are @sigil/kit's machine."),
          t.text(ok, () => `uptime ${uptime()}s`),
        ),
        t.box(
          { ...panel, bind: api.content("CPU"), title: "CPU" },
          t.box(
            row,
            t.text(warm, () =>
              cpu()
                .map((v) => bars[Math.min(7, Math.floor(v / 12.5))])
                .join(""),
            ),
            t.text(strong, () => `${String(cpu().at(-1) ?? 0).padStart(3)}%`),
          ),
        ),
        t.box(
          { ...panel, bind: api.content("Todos"), title: "Todos" },
          For({
            each: todos,
            key: (todo) => todo.id,
            children: (todo) =>
              t.text(
                { inverse: () => selected(todo.id), dim: () => todo.done },
                () => (todo.done ? "[x] " : "[ ] "),
                todo.title,
              ),
          }),
          t.text({ dim: true }, "↑/↓ select  space toggle  a add  d delete"),
        ),
      )
    }),
)
