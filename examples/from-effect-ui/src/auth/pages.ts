import { Effect, Redacted } from "effect"
import { h } from "sigil/dom"
import { component, Show } from "sigil/render"
import { useMachine, valueMachine } from "sigil/machine"
import { Link, Outlet, type Route, Router } from "sigil/router"
import {
  dashboardRoute,
  homeRoute,
  loggedInRoute,
  loginRoute,
  settingsRoute,
} from "../routes.ts"
import { styles } from "../styles.ts"
import {
  checkEmail,
  checkPassword,
  type FieldCheck,
  isValid,
  loginMachine,
  passwordOf,
} from "./Login.ts"
import { CurrentSession } from "./Session.ts"

const card = (title: string, text: string) =>
  h.div(
    { class: styles.card },
    h.h2({ class: styles.title }, title),
    h.p({ class: styles.muted }, text),
  )

export const HomePage = () =>
  h.div(
    { class: styles.page },
    h.h1({ class: styles.display }, "Welcome to Auth Example"),
    h.p(
      { class: styles.muted },
      "A demonstration of authentication with a Model union and route guards.",
    ),
    Link({ class: styles.button, to: loginRoute, children: "Sign In" }),
    h.div(
      { class: styles.column },
      card(
        "Session as a machine",
        "Who is signed in is LoggedOut | LoggedIn, the states of one machine.",
      ),
      card(
        "Route Guards",
        "Protected routes redirect to login. Auth routes redirect to dashboard when logged in.",
      ),
      card(
        "Session Persistence",
        "Session survives page refresh via localStorage, read when the app starts.",
      ),
    ),
  )

/** A field with its label, its ✓ once valid, and its first error. */
const FormField = (props: {
  readonly id: string
  readonly label: string
  readonly type: "email" | "password"
  readonly placeholder: string
  readonly check: () => FieldCheck
  readonly value: () => string
  readonly disabled: () => boolean
  readonly onInput: (value: string) => void
}) =>
  h.div(
    { class: styles.column },
    h.div(
      { class: styles.row },
      h.label({ for: props.id }, props.label),
      Show({
        when: () => props.check()._tag === "Valid",
        children: h.span({ class: styles.ok }, "✓"),
      }),
    ),
    h.input({
      id: props.id,
      class: styles.input,
      type: props.type,
      placeholder: props.placeholder,
      value: props.value,
      disabled: props.disabled,
      "aria-invalid": () => String(props.check()._tag === "Invalid"),
      "aria-describedby": `${props.id}-error`,
      onInput: (event) =>
        props.onInput((event.target as HTMLInputElement).value),
    }),
    h.div({ id: `${props.id}-error`, class: styles.error }, () => {
      const check = props.check()
      return check._tag === "Invalid" ? check.error : ""
    }),
  )

export const LoginPage = component(() =>
  Effect.gen(function* () {
    const form = yield* useMachine(loginMachine)
    const fields = form.select((state) => state.form)
    const submitting = form.select((state) => state._tag === "Submitting")
    const canSubmit = form.select(
      (state) => state._tag === "Editing" && isValid(state.form),
    )
    return h.div(
      { class: styles.page },
      h.div(
        { class: styles.column },
        h.h1({ class: styles.title }, "Sign In"),
        h.p(
          { class: styles.muted },
          'Hint: Use any email with password "password"',
        ),
        h.form(
          {
            class: styles.column,
            "aria-label": "Sign in",
            onSubmit: (event) => {
              event.preventDefault()
              form.send.Submitted()
            },
          },
          FormField({
            id: form.elements.id("email"),
            label: "Email",
            type: "email",
            placeholder: "you@example.com",
            check: () => checkEmail(fields()),
            value: () => fields().email.value,
            disabled: submitting,
            onInput: (value) => form.send.ChangedEmail({ value }),
          }),
          FormField({
            id: form.elements.id("password"),
            label: "Password",
            type: "password",
            placeholder: "Enter your password",
            check: () => checkPassword(fields()),
            value: () => passwordOf(fields()),
            disabled: submitting,
            onInput: (value) =>
              form.send.ChangedPassword({ value: Redacted.make(value) }),
          }),
          h.button(
            {
              class: styles.button,
              type: "submit",
              disabled: () => !canSubmit(),
            },
            () => (submitting() ? "Signing in..." : "Sign In"),
          ),
        ),
        h.p(
          { class: styles.muted },
          "Back to ",
          Link({ class: styles.link, to: homeRoute, children: "Home" }),
        ),
      ),
    )
  }),
)

/** The signed-in nav bar; the page below lands in its `<main>`. */
export const LoggedInLayout = (
  match: Route.MatchHandle<typeof loggedInRoute>,
) =>
  h.div(
    h.nav(
      { class: styles.header },
      h.ul(
        { class: styles.nav },
        h.li(
          Link({
            class: styles.link,
            to: dashboardRoute,
            children: "Dashboard",
          }),
        ),
        h.li(
          Link({ class: styles.link, to: settingsRoute, children: "Settings" }),
        ),
      ),
      h.span(
        { class: styles.muted },
        () => `Signed in as ${match.context().session.email}`,
      ),
    ),
    h.main(Outlet()),
  )

const stat = (title: string, value: string) =>
  h.div(
    { class: styles.card },
    h.h2({ class: styles.muted }, title),
    h.p({ class: styles.display }, value),
  )

export const DashboardPage = (
  match: Route.MatchHandle<typeof dashboardRoute>,
) =>
  h.div(
    { class: styles.page },
    h.h1(
      { class: styles.title },
      () => `Welcome back, ${match.context().session.name}!`,
    ),
    h.p({ class: styles.muted }, "Here is your dashboard."),
    h.div(
      { class: styles.row },
      stat("Total Sessions", "42"),
      stat("Active Projects", "7"),
      stat("Tasks Completed", "128"),
    ),
  )

/** Signing out is work with no value: clear the stored session, then go home. */
const signOut = valueMachine({
  name: "sign-out",
  task: {
    run: Effect.fnUntraced(function* () {
      yield* (yield* CurrentSession).signOut
      yield* (yield* Router).navigate(homeRoute, { replace: true })
    }),
  },
})

const row = (label: string, value: () => string) =>
  h.div(
    { class: styles.spread },
    h.p({ class: styles.muted }, label),
    h.p(value),
  )

export const SettingsPage = Effect.fnUntraced(function* (
  match: Route.MatchHandle<typeof settingsRoute>,
) {
  const out = yield* useMachine(signOut)
  const session = () => match.context().session
  return h.div(
    { class: styles.page },
    h.h1({ class: styles.title }, "Settings"),
    h.div(
      { class: styles.card },
      h.h2({ class: styles.title }, "Account Information"),
      row("User ID", () => session().userId),
      row("Email", () => session().email),
      row("Name", () => session().name),
    ),
    h.div(
      { class: styles.card },
      h.h2({ class: styles.title }, "Actions"),
      h.button(
        {
          class: styles.danger,
          disabled: out.running,
          onClick: () => out.run(),
        },
        "Sign Out",
      ),
    ),
  )
})
