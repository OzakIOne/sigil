import { Context, Effect, Layer, Ref, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { key } from "./keys.ts"

export class Invoice extends Schema.Class<Invoice>("Invoice")({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String,
}) {}

export class User extends Schema.Class<User>("User")({
  id: Schema.Number,
  name: Schema.String,
  email: Schema.String,
}) {}

export class Activity extends Schema.Class<Activity>("Activity")({
  id: Schema.Number,
  text: Schema.String,
}) {}

export const SortBy = Schema.Literals(["name", "id", "email"])
export type SortBy = typeof SortBy.Type

export class InvoiceNotFound extends Schema.TaggedError<InvoiceNotFound>()(
  "InvoiceNotFound",
  { id: Schema.Number },
) {}

export class UserNotFound extends Schema.TaggedError<UserNotFound>()(
  "UserNotFound",
  { id: Schema.Number },
) {}

/** A write the fake server refuses: a title containing "error". */
export class Rejected extends Schema.TaggedError<Rejected>()("Rejected", {
  message: Schema.String,
}) {}

/** Artificial latency in ms; the delay buttons in the shell change it through `Api.setDelay`. */
export interface Delays {
  readonly loader: number
  readonly action: number
  /** The slow part of an invoice page: its activity, shown after the rest. */
  readonly slow: number
}

const seedInvoices = [
  "Website redesign",
  "Hosting renewal",
  "Logo pack",
  "SEO audit",
  "Support retainer",
  "Mobile app sprint",
  "Copywriting",
  "Data migration",
].map(
  (title, i) =>
    new Invoice({ id: i + 1, title, body: `Line items for ${title}.` }),
)

const seedUsers = [
  ["Leanne Graham", "sincere@april.biz"],
  ["Ervin Howell", "shanna@melissa.tv"],
  ["Clementine Bauch", "nathan@yesenia.net"],
  ["Patricia Lebsack", "julianne@kory.org"],
  ["Chelsey Dietrich", "lucio@annie.ca"],
  ["Dennis Schulist", "karley@jasper.info"],
  ["Kurtis Weissnat", "telly@billy.biz"],
  ["Nicholas Runolfsdottir", "sherwood@rosamond.me"],
  ["Glenna Reichert", "chaim@dana.io"],
  ["Clementina DuBuque", "rey@karina.biz"],
].map(([name, email], i) => new User({ id: i + 1, name: name!, email: email! }))

/**
 * The fake backend: invoices, users and an invoice's activity, each with
 * artificial latency so pending UI, preloading and cancellation show. A
 * write invalidates the reactivity keys of what it changed, which reloads
 * the loaders that read them, in place.
 */
export class Api extends Context.Service<
  Api,
  {
    readonly invoices: Effect.Effect<ReadonlyArray<Invoice>>
    readonly invoice: (id: number) => Effect.Effect<Invoice, InvoiceNotFound>
    readonly activity: (id: number) => Effect.Effect<ReadonlyArray<Activity>>
    readonly createInvoice: (draft: {
      readonly title: string
      readonly body: string
    }) => Effect.Effect<Invoice, Rejected>
    readonly patchInvoice: (
      invoice: Invoice,
    ) => Effect.Effect<Invoice, Rejected>
    readonly users: (query: {
      readonly sortBy: SortBy
    }) => Effect.Effect<ReadonlyArray<User>>
    readonly user: (id: number) => Effect.Effect<User, UserNotFound>
    /** Changes the latency of later calls (the shell's delay buttons). */
    readonly setDelays: (delays: Partial<Delays>) => void
  }
>()("sigil-kitchen-sink/Api") {
  static readonly make = Effect.fnUntraced(function* (initial: Delays) {
    const invoices = yield* Ref.make<ReadonlyArray<Invoice>>(seedInvoices)
    const reactivity = yield* Reactivity.Reactivity
    let delays = initial
    const wait = (which: keyof Delays) =>
      Effect.suspend(() => Effect.sleep(delays[which]))
    const refuse = (title: string) =>
      title.toLowerCase().includes("error")
        ? Effect.fail(
            new Rejected({ message: `The server refused "${title}".` }),
          )
        : Effect.void
    return Api.of({
      invoices: Effect.andThen(wait("loader"), Ref.get(invoices)).pipe(
        Effect.withSpan("Api.invoices"),
      ),
      invoice: Effect.fn("Api.invoice")(function* (id: number) {
        yield* wait("loader")
        const found = (yield* Ref.get(invoices)).find((i) => i.id === id)
        if (found === undefined) return yield* new InvoiceNotFound({ id })
        return found
      }),
      activity: Effect.fn("Api.activity")(function* (id: number) {
        yield* wait("slow")
        return [1, 2, 3].map(
          (n) =>
            new Activity({ id: n, text: `Invoice #${id}: reminder ${n} sent` }),
        )
      }),
      createInvoice: Effect.fn("Api.createInvoice")(
        function* (draft: { readonly title: string; readonly body: string }) {
          yield* wait("action")
          yield* refuse(draft.title)
          const all = yield* Ref.get(invoices)
          const invoice = new Invoice({ id: all.length + 1, ...draft })
          yield* Ref.set(invoices, [...all, invoice])
          return invoice
        },
        (effect) => reactivity.mutation([key("invoices")], effect),
      ),
      patchInvoice: (invoice) =>
        reactivity.mutation(
          [key("invoices"), key("invoice", invoice.id)],
          Effect.gen(function* () {
            yield* wait("action")
            yield* refuse(invoice.title)
            yield* Ref.update(invoices, (all) =>
              all.map((i) => (i.id === invoice.id ? invoice : i)),
            )
            return invoice
          }),
        ),
      users: Effect.fn("Api.users")(function* ({ sortBy }) {
        yield* wait("loader")
        return [...seedUsers].sort((a, b) => (a[sortBy] > b[sortBy] ? 1 : -1))
      }),
      user: Effect.fn("Api.user")(function* (id: number) {
        yield* wait("loader")
        const found = seedUsers.find((u) => u.id === id)
        if (found === undefined) return yield* new UserNotFound({ id })
        return found
      }),
      setDelays: (next) => {
        delays = { ...delays, ...next }
      },
    })
  })

  /** The browser's: delays like TanStack's "Fast 3G" preset. */
  static readonly layer = Layer.effect(
    Api,
    Api.make({ loader: 500, action: 500, slow: 1500 }),
  )

  /**
   * Tests': fixed delays that differ per kind, so a scene can tell a page
   * shown before its slow part apart from one shown after (the TestClock
   * makes them free).
   */
  static readonly layerTest = Layer.effect(
    Api,
    Api.make({ loader: 300, action: 400, slow: 2000 }),
  )
}
