import { Context, Layer } from "effect"

/**
 * A plural message: `plural` names the value that picks the branch, a number.
 * An exact branch (`"=0"`, `"=1"`) wins over the locale's CLDR category
 * (`Intl.PluralRules`), which wins over `other`. Give `"=0"` where the locale's
 * category for 0 reads wrong: French files 0 under `one`, so "0 carte" is what
 * `one` prints without it. `#` in a branch prints the value, formatted for the
 * locale.
 */
export interface Plural {
  readonly plural: string
  readonly other: string
  readonly zero?: string
  readonly one?: string
  readonly two?: string
  readonly few?: string
  readonly many?: string
  readonly [exact: `=${number}`]: string
}

/** One message: a template whose `{name}` placeholders take values, or a plural. */
export type Message = string | Plural

/** A locale's messages, by key. */
export interface Catalog {
  readonly [key: string]: Message
}

/** Each locale's catalog, by locale tag (`en`, `fr`, `pt-BR`). */
export interface Catalogs {
  readonly [locale: string]: Catalog
}

/** Every key that any catalog has. */
export type KeyOf<C extends Catalogs> = {
  readonly [L in keyof C]: keyof C[L] & string
}[keyof C]

/** The locales the catalogs cover. */
export type LocaleOf<C extends Catalogs> = keyof C & string

/** Catalogs where each locale has every key: a key one locale lacks is a type error at that locale. */
export type Complete<C extends Catalogs> = {
  readonly [L in keyof C]: { readonly [K in KeyOf<C>]: Message }
}

type Placeholders<S> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholders<Rest>
  : never

type BranchesOf<M> = M[Exclude<keyof M, "plural">]

type NamesOf<M> = M extends string
  ? Placeholders<M>
  : M extends Plural
    ? Placeholders<BranchesOf<M>>
    : never

type CountOf<M> = M extends { readonly plural: infer Name extends string }
  ? Name
  : never

type MessagesAt<C extends Catalogs, K extends string> = {
  readonly [L in keyof C]: K extends keyof C[L] ? C[L][K] : never
}[keyof C]

/** The values a key takes, in every locale: each placeholder, and the number its plural counts. */
export type Values<C extends Catalogs, K extends KeyOf<C>> = {
  readonly [
    Name in NamesOf<MessagesAt<C, K>> | CountOf<MessagesAt<C, K>>
  ]: Name extends CountOf<MessagesAt<C, K>> ? number : string | number
}

/** A key with no placeholder and no plural takes no values; any other key requires them. */
export type Arguments<C extends Catalogs, K extends KeyOf<C>> = [
  keyof Values<C, K>,
] extends [never]
  ? []
  : [values: Values<C, K>]

/** The text of a key in one locale. */
export interface Translate<C extends Catalogs> {
  <K extends KeyOf<C>>(key: K, ...values: Arguments<C, K>): string
}

/** What a view reads with `yield* messages`: the locale its text is in, and the text. */
export interface Translator<C extends Catalogs> {
  readonly locale: LocaleOf<C>
  readonly t: Translate<C>
}

/** The service of one set of catalogs, named by `name`: what a view's `R` shows it needs. */
export interface Messages<Name extends string> {
  readonly _: unique symbol
  readonly name: Name
}

export interface I18n<
  Name extends string,
  C extends Catalogs,
> extends Context.Key<Messages<Name>, Translator<C>> {
  /** The locales of the catalogs, the fallback first. */
  readonly locales: ReadonlyArray<LocaleOf<C>>
  readonly fallback: LocaleOf<C>
  /**
   * The catalog's locale for a tag, or `undefined`: the same tag in any case,
   * else the one of its language (`fr-CA` and `fr_CA` are `fr` when the
   * catalogs have no `fr-CA`). A `:locale` route param or a cookie goes here.
   */
  readonly match: (tag: string | undefined) => LocaleOf<C> | undefined
  /**
   * The locale for a request: the first of `requested` that matches (a URL
   * prefix, a saved choice), else the best of `acceptLanguage` by its
   * q-values, else `fallback`.
   */
  readonly negotiate: (input: {
    readonly requested?: ReadonlyArray<string | undefined>
    readonly acceptLanguage?: string | undefined
  }) => LocaleOf<C>
  /** The service for a locale tag; `fallback` when no catalog matches it. For `provideService`. */
  readonly translator: (tag: string | undefined) => Translator<C>
  /** The service for a locale tag, as a Layer. */
  readonly layer: (tag: string | undefined) => Layer.Layer<Messages<Name>>
}

const placeholder = /\{(\w+)\}|#/g

const fill = (
  template: string,
  values: Readonly<Record<string, unknown>>,
  count: string | undefined,
): string =>
  template.replace(placeholder, (found: string, name: string | undefined) => {
    if (name === undefined) return count ?? found
    const value = values[name]
    return typeof value === "string" || typeof value === "number"
      ? String(value)
      : found
  })

const branchOf = (
  message: Plural,
  rules: Intl.PluralRules,
  count: number,
): string =>
  message[`=${count}`] ?? message[rules.select(count)] ?? message.other

const translatorOf = <C extends Catalogs>(
  catalog: Catalog,
  locale: LocaleOf<C>,
): Translator<C> => {
  const rules = new Intl.PluralRules(locale)
  const numbers = new Intl.NumberFormat(locale)
  const text = (
    key: string,
    values: Readonly<Record<string, unknown>> = {},
  ): string => {
    const message = catalog[key]
    if (message === undefined) return key
    if (typeof message === "string") return fill(message, values, undefined)
    const count = values[message.plural]
    if (typeof count !== "number" || !Number.isFinite(count))
      return fill(message.other, values, undefined)
    return fill(branchOf(message, rules, count), values, numbers.format(count))
  }
  return { locale, t: text as Translate<C> }
}

const languageOf = (tag: string) => tag.split(/[-_]/, 1)[0] ?? tag

const preferences = (header: string | undefined): ReadonlyArray<string> =>
  (header ?? "")
    .split(",")
    .flatMap((entry, position) => {
      const [range = "", ...parameters] = entry.trim().split(";")
      const q = parameters.find((parameter) =>
        parameter.trim().startsWith("q="),
      )
      const quality = q === undefined ? 1 : Number(q.trim().slice(2))
      return range.length === 0 ||
        range === "*" ||
        !(quality > 0 && quality <= 1)
        ? []
        : [{ range, quality, position }]
    })
    .sort((a, b) => b.quality - a.quality || a.position - b.position)
    .map((preference) => preference.range)

/**
 * The messages of an app in each of its locales, and the service a view reads
 * them through. Every catalog has the same keys (a missing one is a type error
 * at its locale), and `t(key, values)` requires exactly the values the key's
 * messages use, in any locale.
 *
 * ```ts
 * const messages = I18n.make({
 *   name: "app/Messages",
 *   fallback: "en",
 *   catalogs: {
 *     en: { hello: "Hello {name}", cards: { plural: "count", one: "# card", other: "# cards" } },
 *     fr: { hello: "Bonjour {name}", cards: { plural: "count", "=0": "Aucune carte", one: "# carte", other: "# cartes" } },
 *   },
 * })
 * const { t } = yield* messages
 * t("cards", { count: 0 }) // "Aucune carte" in fr
 * ```
 */
export const make = <
  const Name extends string,
  const C extends Catalogs,
>(options: {
  readonly name: Name
  readonly fallback: NoInfer<LocaleOf<C>>
  readonly catalogs: C & Complete<C>
}): I18n<Name, C> => {
  const key = Context.Service<Messages<Name>, Translator<C>>(options.name)
  const catalogs: Catalogs = options.catalogs
  const locales: ReadonlyArray<LocaleOf<C>> = [
    options.fallback,
    ...Object.keys(catalogs).filter((locale) => locale !== options.fallback),
  ]
  const byTag = new Map(
    locales.map((locale) => [locale.toLowerCase().replace("_", "-"), locale]),
  )
  const match = (tag: string | undefined): LocaleOf<C> | undefined => {
    if (tag === undefined) return undefined
    const normalized = tag.trim().toLowerCase().replace("_", "-")
    return byTag.get(normalized) ?? byTag.get(languageOf(normalized))
  }
  const negotiate = (input: {
    readonly requested?: ReadonlyArray<string | undefined>
    readonly acceptLanguage?: string | undefined
  }): LocaleOf<C> => {
    for (const tag of [
      ...(input.requested ?? []),
      ...preferences(input.acceptLanguage),
    ]) {
      const found = match(tag)
      if (found !== undefined) return found
    }
    return options.fallback
  }
  const translators = new Map(
    locales.map((locale) => [
      locale,
      translatorOf<C>(catalogs[locale] ?? {}, locale),
    ]),
  )
  const translator = (tag: string | undefined): Translator<C> =>
    translators.get(match(tag) ?? options.fallback) ??
    translatorOf<C>({}, options.fallback)
  const layer = (tag: string | undefined) => Layer.succeed(key, translator(tag))
  return Object.assign(key, {
    locales,
    fallback: options.fallback,
    match,
    negotiate,
    translator,
    layer,
  })
}
