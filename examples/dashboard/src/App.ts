import { css } from "@sigil/design"
import { Effect, Schema } from "effect"
import { component, For, h, Show } from "sigil/dom"
import {
  Event,
  Machine,
  type Projected,
  State,
  useMachine,
  valueMachine,
} from "sigil/machine"
import { onCleanup } from "sigil/signal"
import { feed as feedMachine, type FeedState } from "./feed.ts"
import { Market, type Quote } from "./Market.ts"

const cell = {
  textAlign: "left",
  paddingBlock: "xs",
  paddingInline: "sm",
  borderBottomWidth: "hairline",
  borderBottomStyle: "solid",
  borderBottomColor: "line",
} as const

const field = {
  backgroundColor: "surface",
  color: "text",
  borderWidth: "hairline",
  borderStyle: "solid",
  borderColor: "edge",
  borderRadius: "md",
} as const

const badge = {
  fontSize: "caption",
  paddingBlock: "xs",
  paddingInline: "sm",
  borderRadius: "full",
} as const

const styles = {
  page: css.class({
    maxWidth: "page",
    marginInline: "auto",
    marginBlock: "xl",
    paddingInline: "lg",
  }),
  title: css.class({ fontWeight: "light" }),
  grid: css.class({
    display: "grid",
    gap: "lg",
    md: { gridTemplateColumns: "wideNarrow" },
  }),
  card: css.class({
    backgroundColor: "panel",
    borderWidth: "hairline",
    borderStyle: "solid",
    borderColor: "line",
    borderRadius: "lg",
    padding: "lg",
  }),
  cardHeader: css.class({
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  }),
  cardTitle: css.class({ fontSize: "body", margin: 0 }),
  actions: css.class({ display: "flex", gap: "sm", marginBlock: "md" }),
  button: css.class(field, {
    backgroundColor: "control",
    paddingBlock: "xs",
    paddingInline: "md",
    cursor: "pointer",
    _hover: { borderColor: "muted" },
  }),
  table: css.class({
    width: "full",
    borderCollapse: "collapse",
    fontVariantNumeric: "tabular",
  }),
  cell: css.class(cell),
  num: css.class(cell, { textAlign: "right" }),
  up: css.class(cell, { textAlign: "right", color: "up" }),
  down: css.class(cell, { textAlign: "right", color: "down" }),
  muted: css.class({ color: "muted", fontSize: "small" }),
  search: css.class(field, {
    width: "full",
    boxSizing: "border-box",
    padding: "sm",
    marginTop: "md",
  }),
  results: css.class({ listStyle: "none", padding: 0 }),
}

/** One class per badge, picked by a reactive `class` binding. */
const badges = {
  Offline: css.class(badge, { backgroundColor: "edge" }),
  Connecting: css.class(badge, { backgroundColor: "info" }),
  Reconnecting: css.class(badge, { backgroundColor: "error" }),
  Closed: css.class(badge, { backgroundColor: "edge" }),
  Live: css.class(badge, { backgroundColor: "ok" }),
  Paused: css.class(badge, { backgroundColor: "warn" }),
}

/** The badge of a feed state: Live is its connection's status until it is open. */
const badgeOf = (state: FeedState): keyof typeof badges =>
  state._tag !== "Live"
    ? state._tag
    : state.link === "Open"
      ? "Live"
      : state.link

/** Two text bindings per row; the row itself is built once. */
const QuoteRow = (quote: Projected<Quote>) =>
  h.tr(
    h.th({ scope: "row", class: styles.cell }, quote.symbol),
    h.td({ class: styles.num }, () => quote.price.toFixed(2)),
    h.td(
      {
        class: () =>
          quote.change > 0
            ? styles.up
            : quote.change < 0
              ? styles.down
              : styles.num,
      },
      () =>
        (quote.change > 0 ? "▲ " : quote.change < 0 ? "▼ " : "") +
        Math.abs(quote.change).toFixed(2),
    ),
  )

/** A number that only goes up, for the page's own measurements. */
const counter = valueMachine({
  name: "writes",
  schema: Schema.Number,
  initial: 0,
  events: { Add: { n: Schema.Number } },
  on: { Add: (total, { n }) => total + n },
})

const Feed = component(() =>
  Effect.gen(function* () {
    const feed = yield* useMachine(feedMachine)
    const writes = yield* useMachine(counter)
    const status = feed.select(badgeOf)
    const ticks = feed.select((s) => s.ticks)
    const written = writes.value
    return h.section(
      { class: styles.card },
      h.header(
        { class: styles.cardHeader },
        h.h2({ class: styles.cardTitle }, "Feed"),
        h.span({ class: () => badges[status()] }, status),
      ),
      h.div(
        { class: styles.actions },
        Show({
          when: () => feed.can.Connect(),
          children: h.button(
            {
              class: styles.button,
              onClick: () => feed.send.Connect(),
            },
            "Connect",
          ),
        }),
        Show({
          when: () => feed.matches("Live"),
          children: h.button(
            {
              class: styles.button,
              onClick: () => feed.send.Pause(),
            },
            "Pause",
          ),
        }),
        Show({
          when: () => feed.matches("Paused"),
          children: h.button(
            {
              class: styles.button,
              onClick: () => feed.send.Resume(),
            },
            "Resume",
          ),
        }),
        Show({
          when: () => !feed.matches("Offline"),
          children: h.button(
            {
              class: styles.button,
              onClick: () => feed.send.Disconnect(),
            },
            "Disconnect",
          ),
        }),
      ),
      h.table(
        {
          class: styles.table,
          ref: (table) => {
            const observer = new MutationObserver((records) =>
              writes.send.Add({ n: records.length }),
            )
            observer.observe(table, {
              subtree: true,
              characterData: true,
              childList: true,
              attributes: true,
            })
            onCleanup(() => observer.disconnect())
          },
        },
        h.thead(
          h.tr(
            h.th({ class: styles.cell }, "Symbol"),
            h.th({ class: styles.num }, "Price"),
            h.th({ class: styles.num }, "Change"),
          ),
        ),
        h.tbody(
          For({ each: feed.project((s) => s.quotes), children: QuoteRow }),
        ),
      ),
      h.p(
        { class: styles.muted },
        () =>
          `${ticks()} ticks · ${written()} DOM mutations (text and class only)`,
      ),
    )
  }),
)

const fields = {
  text: Schema.String,
  results: Schema.NullOr(Schema.Array(Schema.String)),
  cancelled: Schema.Number,
}
const SearchState = State({
  Waiting: fields,
  Searching: fields,
  Shown: fields,
})
const SearchEvent = Event({
  Typed: { text: Schema.String },
  Settled: {},
  Found: { results: Schema.Array(Schema.String) },
})

/**
 * Type-ahead: a keystroke re-enters `Waiting`, which restarts its 200 ms
 * timeout; typing while `Searching` leaves it, which interrupts the search,
 * and counts it. The counter shows how many searches were cancelled instead
 * of racing.
 */
const search = Machine.make({
  name: "search",
  state: SearchState,
  event: SearchEvent,
  initial: SearchState.Searching({ text: "", results: null, cancelled: 0 }),
})
  .reenter(
    [SearchState.Waiting, SearchState.Shown],
    SearchEvent.Typed,
    ({ state, event }) => SearchState.Waiting.with(state, { text: event.text }),
  )
  .on(SearchState.Searching, SearchEvent.Typed, ({ state, event }) =>
    SearchState.Waiting.with(state, {
      text: event.text,
      cancelled: state.cancelled + 1,
    }),
  )
  .timeout(SearchState.Waiting, { duration: 200, event: SearchEvent.Settled })
  .on(SearchState.Waiting, SearchEvent.Settled, ({ state }) =>
    SearchState.Searching.with(state, {}),
  )
  .task(
    SearchState.Searching,
    ({ state }) => Market.use((market) => market.search(state.text)),
    { onSuccess: (results) => SearchEvent.Found({ results }) },
  )
  .on(SearchState.Searching, SearchEvent.Found, ({ state, event }) =>
    SearchState.Shown.with(state, { results: event.results }),
  )

const Search = component(() =>
  Effect.gen(function* () {
    const query = yield* useMachine(search)
    const results = query.select((s) => s.results)
    const cancelled = query.select((s) => s.cancelled)
    return h.section(
      { class: styles.card },
      h.header(
        { class: styles.cardHeader },
        h.h2({ class: styles.cardTitle }, "Search symbols"),
      ),
      h.input({
        class: styles.search,
        placeholder: "Type fast…",
        value: query.select((s) => s.text),
        onInput: (event) =>
          query.send.Typed({ text: event.currentTarget.value }),
      }),
      h.p(
        { class: styles.muted },
        () =>
          `${query.matches("Searching") ? "searching… " : ""}${cancelled()} superseded searches interrupted`,
      ),
      h.ul({ class: styles.results }, () => {
        const value = results()
        return value === null
          ? h.li({ class: styles.muted }, "…")
          : value.length === 0
            ? h.li({ class: styles.muted }, "no match")
            : value.map((symbol) => h.li(symbol))
      }),
    )
  }),
)

export const App = component(() =>
  h.main(
    { class: styles.page },
    h.h1({ class: styles.title }, "sigil dashboard"),
    h.div({ class: styles.grid }, Feed(), Search()),
  ),
)
