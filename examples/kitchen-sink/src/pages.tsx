import { Outlet, Route } from "sigil/router"
import {
  DashboardIndex,
  DashboardLayout,
  InvoicesIndex,
  InvoicesLayout,
} from "./pages/Dashboard.tsx"
import { LoginPage, ProfilePage } from "./pages/Auth.tsx"
import { Shell } from "./pages/Shell.tsx"
import { UserPage, UsersIndex, UsersLayout } from "./pages/UsersPage.tsx"
import {
  dashboardIndexRoute,
  dashboardRoute,
  expensiveRoute,
  indexRoute,
  invoiceRoute,
  invoicesIndexRoute,
  invoicesRoute,
  layoutRoute,
  longRoute,
  loginRoute,
  profileRoute,
  rootRoute,
  routeA,
  routeB,
  usersIndexRoute,
  usersRoute,
  userRoute,
} from "./routes.tsx"
import { styles } from "./styles.ts"

/** What each route renders. */
export const pages = [
  Route.page(rootRoute, Shell),
  Route.page(indexRoute, () => (
    <section>
      <h2>Welcome Home!</h2>
      <p>
        As you navigate, routes render once their data is ready. A load longer
        than 1 s shows a spinner for at least 500 ms. Hovering a link preloads
        its route after 50 ms. Change the loader delay in the sandbox panel.
      </p>
    </section>
  )),
  Route.page(dashboardRoute, DashboardLayout),
  Route.page(dashboardIndexRoute, DashboardIndex),
  Route.page(invoicesRoute, InvoicesLayout),
  Route.page(invoicesIndexRoute, InvoicesIndex),
  Route.page(
    invoiceRoute,
    Route.lazy(() => import("./pages/InvoicePage.tsx")),
  ),
  Route.page(usersRoute, UsersLayout),
  Route.page(usersIndexRoute, UsersIndex),
  Route.page(userRoute, UserPage),
  Route.page(
    expensiveRoute,
    Route.lazy(() => import("./pages/Expensive.tsx")),
  ),
  Route.page(longRoute, () => (
    <section>
      <h2>Long page</h2>
      <p class={styles.muted}>
        Scroll down, or scroll the box, open another page, then go back: both
        scroll positions are restored.
      </p>
      {/* An element's scroll is restored by its `data-scroll-restoration-id`. */}
      <div
        role="region"
        aria-label="Items"
        data-scroll-restoration-id="long-items"
        style={{ "max-height": "12rem", overflow: "auto" }}
      >
        {Array.from({ length: 40 }, (_, i) => (
          <div class={styles.item}>{`Item ${i + 1}`}</div>
        ))}
      </div>
      {Array.from({ length: 40 }, (_, i) => (
        <div class={styles.item}>{`Row ${i + 1}`}</div>
      ))}
    </section>
  )),
  Route.page(loginRoute, LoginPage),
  Route.page(profileRoute, ProfilePage),
  Route.page(layoutRoute, () => (
    <div>
      <p>Pathless layout</p>
      <hr />
      <Outlet />
    </div>
  )),
  Route.page(routeA, () => <p>I'm A</p>),
  Route.page(routeB, () => <p>I'm B</p>),
]
