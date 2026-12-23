import { it } from "@effect/vitest"
import { Effect } from "effect"
import { describe, expect } from "vitest"
import { h } from "sigil/dom"
import { I18n } from "sigil/i18n"
import { component, provideService } from "sigil/render"
import { renderToString } from "sigil/tree"

type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false

const messages = I18n.make({
  name: "test/Messages",
  fallback: "en",
  catalogs: {
    en: {
      title: "Lessons",
      hello: "Hello {name}",
      cards: { plural: "count", one: "# card", other: "# cards" },
      due: {
        plural: "count",
        "=0": "Nothing due in {deck}",
        one: "One card due in {deck}",
        other: "# cards due in {deck}",
      },
    },
    fr: {
      title: "Leçons",
      hello: "Bonjour {name}",
      cards: {
        plural: "count",
        "=0": "Aucune carte",
        one: "# carte",
        other: "# cartes",
      },
      due: {
        plural: "count",
        "=0": "Rien à revoir dans {deck}",
        one: "# carte à revoir dans {deck}",
        other: "# cartes à revoir dans {deck}",
      },
    },
    "pt-BR": {
      title: "Lições",
      hello: "Olá {name}",
      cards: { plural: "count", one: "# cartão", other: "# cartões" },
      due: {
        plural: "count",
        "=0": "Nada para revisar em {deck}",
        other: "# cartões para revisar em {deck}",
      },
    },
  },
})

describe("I18n.make", () => {
  it("fills placeholders in the locale's template", () => {
    const { t } = messages.translator("fr")
    expect(t("title")).toBe("Leçons")
    expect(t("hello", { name: "Ada" })).toBe("Bonjour Ada")
  })

  it("picks the CLDR category of each locale, with an exact branch first", () => {
    const en = messages.translator("en").t
    const fr = messages.translator("fr").t
    expect(en("cards", { count: 0 })).toBe("0 cards")
    expect(en("cards", { count: 1 })).toBe("1 card")
    expect(fr("cards", { count: 0 })).toBe("Aucune carte")
    expect(fr("cards", { count: 1 })).toBe("1 carte")
    expect(fr("cards", { count: 1.5 })).toBe("1,5 carte")
    expect(fr("cards", { count: 2 })).toBe("2 cartes")
  })

  it("prints # as the count formatted for the locale, and fills the branch's placeholders", () => {
    const { t } = messages.translator("en")
    expect(t("cards", { count: 1200 })).toBe("1,200 cards")
    expect(t("due", { count: 0, deck: "Kanji" })).toBe("Nothing due in Kanji")
    expect(t("due", { count: 3, deck: "Kanji" })).toBe("3 cards due in Kanji")
  })

  it("matches a tag in any case, else its language, and falls back for the rest", () => {
    expect(messages.match("FR")).toBe("fr")
    expect(messages.match("fr-CA")).toBe("fr")
    expect(messages.match("pt_br")).toBe("pt-BR")
    expect(messages.match("de")).toBeUndefined()
    expect(messages.translator("de").locale).toBe("en")
    expect(messages.translator(undefined).locale).toBe("en")
    expect(messages.locales).toEqual(["en", "fr", "pt-BR"])
  })

  it("negotiates a requested tag before Accept-Language, by q-value then order", () => {
    expect(
      messages.negotiate({
        requested: [undefined, "fr"],
        acceptLanguage: "pt-BR",
      }),
    ).toBe("fr")
    expect(
      messages.negotiate({
        requested: ["xx"],
        acceptLanguage: "de;q=0.9, fr-CH;q=0.8, pt-BR;q=0.85, *;q=0.5",
      }),
    ).toBe("pt-BR")
    expect(messages.negotiate({ acceptLanguage: "fr;q=0, de" })).toBe("en")
    expect(messages.negotiate({})).toBe("en")
  })

  it.effect("is the service a view reads, from a Layer", () =>
    Effect.gen(function* () {
      const { locale, t } = yield* messages
      expect(locale).toBe("fr")
      expect(t("cards", { count: 0 })).toBe("Aucune carte")
    }).pipe(Effect.provide(messages.layer("fr-FR"))),
  )

  it.effect("renders a subtree in the locale its parent provides", () =>
    Effect.gen(function* () {
      const Heading = component({ tag: "Heading" }, () =>
        Effect.gen(function* () {
          const { t } = yield* messages
          return h.h1({}, t("title"))
        }),
      )
      const html = yield* renderToString(
        h.div({}, [
          provideService(Heading(), messages, messages.translator("fr")),
          provideService(Heading(), messages, messages.translator("pt-BR")),
        ]),
      )
      expect(html).toContain("<h1>Leçons</h1>")
      expect(html).toContain("<h1>Lições</h1>")
    }),
  )

  it("types the values each key takes from every locale's message", () => {
    const { t } = messages.translator("en")
    const checks: [
      Equals<
        I18n.Values<typeof catalogs, "hello">,
        { readonly name: string | number }
      >,
      Equals<I18n.Arguments<typeof catalogs, "title">, []>,
    ] = [true, true]
    expect(checks).toEqual([true, true])
    // @ts-expect-error a plural requires its count
    t("cards")
    // @ts-expect-error the count is a number
    t("cards", { count: "2" })
    // @ts-expect-error `deck` is used by every branch of `due`
    t("due", { count: 2 })
    // @ts-expect-error no catalog has this key
    t("missing")
  })
})

const catalogs = {
  en: { hello: "Hello {name}", title: "Lessons" },
  fr: { hello: "Bonjour {name}", title: "Leçons" },
} as const
