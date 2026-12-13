import { Effect, Schema } from "effect"
import { For } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { Link, Outlet, type Route, Router } from "sigil/router"
import { Api, Invoice } from "../Api.ts"
import {
  dashboardIndexRoute,
  dashboardRoute,
  invoiceRoute,
  invoicesRoute,
  usersRoute,
} from "../routes.tsx"
import { styles } from "../styles.ts"

export const DashboardLayout = () => (
  <section>
    <h2>Dashboard</h2>
    <nav aria-label="Dashboard" class={styles.tabs}>
      <Link class={styles.link} to={dashboardRoute} exact>
        Summary
      </Link>
      <Link class={styles.link} to={invoicesRoute}>
        Invoices
      </Link>
      <Link class={styles.link} to={usersRoute}>
        Users
      </Link>
    </nav>
    <Outlet />
  </section>
)

export const DashboardIndex = (
  match: Route.MatchHandle<typeof dashboardIndexRoute>,
) => (
  <p>
    Welcome to the dashboard! You have{" "}
    <strong>{() => `${match.data().length} total invoices`}</strong>.
  </p>
)

/** The invoice list; the row whose page is loading shows a spinner (TanStack's `<MatchRoute pending>`). */
export const InvoicesLayout = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof invoicesRoute>,
) {
  const router = yield* Router
  const invoices = match.project()
  return (
    <div class={styles.split}>
      <ul aria-label="Invoices" class={styles.list}>
        <For each={invoices}>
          {(invoice) => (
            <li>
              <Link
                class={styles.link}
                to={invoiceRoute}
                params={{ invoiceId: invoice.id }}
              >
                {() => `#${invoice.id} - ${invoice.title.slice(0, 16)}`}
              </Link>
              {() =>
                router.pendingLocation()?.pathname ===
                invoiceRoute.href({ params: { invoiceId: invoice.id } }) ? (
                  <span class={styles.muted} data-pending>
                    {" ⍥"}
                  </span>
                ) : null
              }
            </li>
          )}
        </For>
      </ul>
      <div>
        <Outlet />
      </div>
    </div>
  )
})

/**
 * Creating an invoice: work with no value of its own, given the form's fields
 * at the submit. `Running` is "pending" (the button is disabled, a second
 * submit is ignored), `Done` / `Failed` show the outcome. The write
 * invalidates `key("invoices")`, so the list and the summary reload in place:
 * TanStack's `onSuccess: () => router.invalidate()` is not needed.
 */
export const createInvoice = valueMachine({
  name: "create-invoice",
  task: {
    input: Schema.Struct({ title: Schema.String, body: Schema.String }),
    success: Invoice,
    run: ({ input }) => Api.use((api) => api.createInvoice(input)),
  },
})

export const InvoicesIndex = Effect.fnUntraced(function* () {
  const create = yield* useMachine(createInvoice)
  return (
    <form
      aria-label="New invoice"
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.target as HTMLFormElement)
        create.run({
          title: String(data.get("title") ?? ""),
          body: String(data.get("body") ?? ""),
        })
      }}
    >
      <h3>Create a new invoice</h3>
      <p>
        <input
          class={styles.input}
          name="title"
          aria-label="Title"
          placeholder="Invoice title"
          disabled={create.running}
        />
      </p>
      <p>
        <textarea
          class={styles.input}
          name="body"
          aria-label="Body"
          rows={4}
          disabled={create.running}
        />
      </p>
      <button class={styles.button} disabled={create.running}>
        {() => (create.running() ? "Creating…" : "Create")}
      </button>{" "}
      {() =>
        create.matches("Done") ? (
          <span role="status" class={styles.ok}>
            {`Created #${create.result()?.id}!`}
          </span>
        ) : create.matches("Failed") ? (
          <span role="alert" class={styles.error}>
            Failed to create.
          </span>
        ) : null
      }
    </form>
  )
})
