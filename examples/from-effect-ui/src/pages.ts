import { h } from "sigil/dom"
import { Link, Outlet, Route } from "sigil/router"
import {
  DashboardPage,
  HomePage,
  LoggedInLayout,
  LoginPage,
  SettingsPage,
} from "./auth/pages.ts"
import { Counter } from "./counter/Counter.ts"
import { Counters } from "./counters/Counters.ts"
import { FilePreview } from "./file-preview/FilePreview.ts"
import {
  authRoute,
  counterRoute,
  countersRoute,
  dashboardRoute,
  filePreviewRoute,
  homeRoute,
  indexRoute,
  loggedInRoute,
  loginRoute,
  rootRoute,
  settingsRoute,
  snakeRoute,
  uploadsRoute,
} from "./routes.ts"
import { SnakeGame } from "./snake/SnakeGame.ts"
import { styles } from "./styles.ts"
import { Uploads } from "./uploads/Uploads.ts"

const RootLayout = () =>
  h.div(
    { class: styles.app },
    h.header(
      { class: styles.header },
      h.strong("effect/ui examples in sigil"),
      h.nav(
        { class: styles.nav, "aria-label": "Examples" },
        Link({ class: styles.link, to: counterRoute, children: "Counter" }),
        Link({ class: styles.link, to: countersRoute, children: "Counters" }),
        Link({ class: styles.link, to: uploadsRoute, children: "Uploads" }),
        Link({ class: styles.link, to: snakeRoute, children: "Snake" }),
        Link({
          class: styles.link,
          to: filePreviewRoute,
          children: "File preview",
        }),
        Link({ class: styles.link, to: homeRoute, children: "Auth" }),
      ),
    ),
    h.main(Outlet()),
  )

export const pages = [
  Route.page(rootRoute, RootLayout),
  Route.page(indexRoute, () =>
    h.section(
      { class: styles.page },
      h.h1({ class: styles.title }, "effect/ui's examples, ported to sigil"),
      h.p(
        { class: styles.muted },
        "Each link above is one of effect/ui's example apps, with its tests translated to sigil scenes.",
      ),
    ),
  ),
  Route.page(counterRoute, () => Counter()),
  Route.page(countersRoute, () => Counters()),
  Route.page(uploadsRoute, () => Uploads()),
  Route.page(snakeRoute, () => SnakeGame({})),
  Route.page(filePreviewRoute, () => FilePreview()),
  Route.page(authRoute, () => Outlet()),
  Route.page(homeRoute, HomePage),
  Route.page(loginRoute, () => LoginPage()),
  Route.page(loggedInRoute, LoggedInLayout),
  Route.page(dashboardRoute, DashboardPage),
  Route.page(settingsRoute, SettingsPage),
]
