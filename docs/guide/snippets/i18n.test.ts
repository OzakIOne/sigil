import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { expect } from "vitest"
import { h } from "sigil/dom"
import { I18n } from "sigil/i18n"
import { component, provideService } from "sigil/render"
import { Outlet, Route, Router, RouterView } from "sigil/router"
import { role, Scene } from "sigil/test"

// messages.ts: every locale has every key, and `t` knows the values each one takes.
const messages = I18n.make({
  name: "app/Messages",
  fallback: "en",
  catalogs: {
    en: {
      title: "Lessons",
      due: { plural: "count", one: "# card due", other: "# cards due" },
    },
    fr: {
      title: "Leçons",
      // French files 0 under `one`: the exact branch keeps "0 carte" out.
      due: {
        plural: "count",
        "=0": "Rien à revoir",
        one: "# carte à revoir",
        other: "# cartes à revoir",
      },
    },
  },
})

// A component reads the service; its view's `R` says it needs it.
const Due = component((props: { readonly count: number }) =>
  Effect.gen(function* () {
    const { t } = yield* messages
    return h.p(t("due", { count: props.count }))
  }),
)

// routes.ts: the locale is the first segment of the URL.
const rootRoute = Route.root()
const localeRoute = Route.make(rootRoute, {
  path: ":locale",
  params: { locale: Schema.String },
})
const lessonsRoute = Route.make(localeRoute, { path: "lessons" })

const pages = [
  // The layout gives the pages under it the locale of its URL.
  Route.page(localeRoute, (match) =>
    provideService(
      h.main(Outlet()),
      messages,
      messages.translator(match.params.locale),
    ),
  ),
  Route.page(lessonsRoute, () =>
    Effect.gen(function* () {
      const { t } = yield* messages
      return h.section(h.h1(t("title")), Due({ count: 0 }))
    }),
  ),
]

// server.ts: a request without a locale in its URL gets the best of its Accept-Language.
const localeOf = (request: { readonly acceptLanguage: string }) =>
  messages.negotiate({ acceptLanguage: request.acceptLanguage })

const app = (url: string) =>
  Scene.make(RouterView(), {
    url,
    layers: [
      // What a page outside `:locale` reads: here the fallback.
      messages.layer(undefined),
      Router.layer({ root: rootRoute, pages }),
    ],
  })

it.effect("a page reads the locale its layout provides", () =>
  Effect.gen(function* () {
    const scene = yield* app("/fr/lessons")
    yield* scene.expect(role("heading")).toHaveText("Leçons")
    yield* scene.expect(role("paragraph")).toHaveText("Rien à revoir")
    yield* scene.run(
      Effect.flatMap(Router, (router) =>
        router.navigate(lessonsRoute, { params: { locale: "en" } }),
      ),
    )
    yield* scene.expect(role("heading")).toHaveText("Lessons")
    yield* scene.expect(role("paragraph")).toHaveText("0 cards due")
    expect(localeOf({ acceptLanguage: "fr-CA, en;q=0.5" })).toBe("fr")
  }).pipe(Effect.scoped),
)
