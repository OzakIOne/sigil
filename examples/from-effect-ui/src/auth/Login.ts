import { Context, Effect, Layer, Redacted, Schema } from "effect"
import { Event, Machine, State } from "sigil/machine"
import { HostEffects } from "sigil/render"
import { Elements } from "sigil/machine"
import { Router } from "sigil/router"
import { dashboardRoute } from "../routes.ts"
import { CurrentSession, Session } from "./Session.ts"

/**
 * effect/ui's `LoginPage`: a validated form (its kit's `Validation.make`
 * with `mode: "onChange"`), a 1 s fake auth request, and on failure the
 * error on the password field with focus moved to it. sigil has no form
 * validation helper: the rules, what each field shows, and when, are
 * written here as pure functions of the form.
 */

export class InvalidCredentials extends Schema.TaggedError<InvalidCredentials>()(
  "InvalidCredentials",
  { message: Schema.String },
) {}

/** effect/ui's `SimulateAuthRequest` Command: a service, so a test can swap it. */
export class Auth extends Context.Service<
  Auth,
  {
    readonly signIn: (
      email: string,
      password: Redacted.Redacted<string>,
    ) => Effect.Effect<Session, InvalidCredentials>
  }
>()("from-effect-ui/auth/Auth") {
  static readonly layer = Layer.succeed(
    Auth,
    Auth.of({
      signIn: Effect.fn("Auth.signIn")(function* (email, password) {
        yield* Effect.sleep("1 second")
        if (Redacted.value(password) !== "password")
          return yield* new InvalidCredentials({
            message: "Invalid credentials",
          })
        const [name] = email.split("@")
        return {
          userId: "1",
          email,
          name: name === "" || name === undefined ? email : name,
        }
      }),
    }),
  )
}

const Field = Schema.Struct({ value: Schema.String, touched: Schema.Boolean })
const Secret = Schema.Struct({
  value: Schema.Redacted(Schema.String),
  touched: Schema.Boolean,
})

export const Form = Schema.Struct({
  email: Field,
  password: Secret,
  /** Set by a submit: every field shows its errors from then on. */
  submitted: Schema.Boolean,
  /** The server's rejection, shown on the password until it changes. */
  rejected: Schema.optional(Schema.String),
})
export type Form = typeof Form.Type

const emptyForm: Form = {
  email: { value: "", touched: false },
  password: { value: Redacted.make(""), touched: false },
  submitted: false,
}

/** What a field shows: nothing yet, valid (✓), or its first error. */
export type FieldCheck =
  | { readonly _tag: "NotValidated" }
  | { readonly _tag: "Valid" }
  | { readonly _tag: "Invalid"; readonly error: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const shown = (
  touched: boolean,
  form: Form,
  error: string | undefined,
): FieldCheck =>
  !touched && !form.submitted
    ? { _tag: "NotValidated" }
    : error === undefined
      ? { _tag: "Valid" }
      : { _tag: "Invalid", error }

export const checkEmail = (form: Form): FieldCheck =>
  shown(
    form.email.touched,
    form,
    form.email.value === ""
      ? "Email is required"
      : EMAIL.test(form.email.value)
        ? undefined
        : "Please enter a valid email",
  )

export const checkPassword = (form: Form): FieldCheck =>
  shown(
    form.password.touched,
    form,
    Redacted.value(form.password.value) === ""
      ? "Password is required"
      : form.rejected,
  )

export const isValid = (form: Form): boolean =>
  form.email.value !== "" &&
  EMAIL.test(form.email.value) &&
  Redacted.value(form.password.value) !== "" &&
  form.rejected === undefined

export const LoginState = State({
  Editing: { form: Form },
  Submitting: { form: Form },
})
export const LoginEvent = Event({
  ChangedEmail: { value: Schema.String },
  ChangedPassword: { value: Schema.Redacted(Schema.String) },
  Submitted: {},
  Failed: { error: Schema.String },
})

export const loginMachine = Machine.make({
  name: "login",
  state: LoginState,
  event: LoginEvent,
  initial: LoginState.Editing({ form: emptyForm }),
})
  .on(LoginState.Editing, LoginEvent.ChangedEmail, ({ state, event }) =>
    LoginState.Editing({
      form: { ...state.form, email: { value: event.value, touched: true } },
    }),
  )
  .on(LoginState.Editing, LoginEvent.ChangedPassword, ({ state, event }) => {
    const { rejected: _, ...form } = state.form
    return LoginState.Editing({
      form: { ...form, password: { value: event.value, touched: true } },
    })
  })
  // A submit while Submitting is not taken: a double submit sends once.
  .on(LoginState.Editing, LoginEvent.Submitted, ({ state }) => {
    const form = { ...state.form, submitted: true }
    return isValid(form)
      ? LoginState.Submitting({ form })
      : LoginState.Editing({ form })
  })
  .task(
    LoginState.Submitting,
    Effect.fnUntraced(function* ({ state }) {
      const auth = yield* Auth
      const session = yield* auth.signIn(
        state.form.email.value,
        state.form.password.value,
      )
      // effect/ui emits `SignedIn` to the root, which saves it and navigates.
      yield* (yield* CurrentSession).signIn(session)
      yield* (yield* Router).navigate(dashboardRoute, { replace: true })
    }),
    {
      name: "sign-in",
      onFailure: (error) => LoginEvent.Failed({ error: error.message }),
    },
  )
  .on(LoginState.Submitting, LoginEvent.Failed, ({ state, event }) =>
    LoginState.Editing({ form: { ...state.form, rejected: event.error } }),
  )
  // effect/ui's `FormFocusInvalid`: after a rejection, focus the field in error.
  .spawn(LoginState.Editing, ({ state }) =>
    state.form.rejected === undefined
      ? Effect.void
      : Effect.gen(function* () {
          const host = yield* HostEffects
          const elements = yield* Elements
          yield* host.shown(elements.id("password"))
          host.focus(elements.id("password"))
        }),
  )

export const passwordOf = (form: Form): string =>
  Redacted.value(form.password.value)
