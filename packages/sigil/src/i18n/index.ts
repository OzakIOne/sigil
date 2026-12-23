/**
 * Translated text: `I18n.make({ name, fallback, catalogs })` declares an
 * app's messages in each locale, type-checked so every locale has every key
 * and `t(key, values)` takes exactly the values the key uses. The result is
 * the service a view reads (`const { locale, t } = yield* messages`), with
 * `layer(tag)` and `translator(tag)` to provide it for a locale and
 * `negotiate` to pick one from a URL, a saved choice or `Accept-Language`.
 */
export * as I18n from "./i18n.ts"
