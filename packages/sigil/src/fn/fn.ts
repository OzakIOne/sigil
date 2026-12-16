import {
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Schema,
  SchemaAST,
  Scope,
} from "effect"
import { HttpClient, HttpClientRequest, UrlParams } from "effect/http"
import { Reactivity } from "effect/reactivity"
import {
  Rpc,
  RpcClient,
  RpcClientError,
  RpcGroup,
  RpcSerialization,
} from "effect/rpc"
import { origin, originHeader } from "../live/live.ts"
import { Router, RouterState } from "../router/router.ts"

/**
 * Server functions: a call defined once by its Schemas, run on the server
 * and called from the browser. Underneath it is an Effect RPC (`effect/rpc`)
 * over HTTP; what sigil adds is the single-flight answer (the call's value
 * and the new data of the loaders its write invalidated) and the form a page
 * submits without JavaScript.
 */

/** Where the server serves the calls (`POST`, Effect RPC) and the forms (`POST <path>/<name>`). */
export const fnPath = "/_sigil/fn"

/** The page the browser shows when it calls: the server answers with its loaders' new data. */
export const hrefHeader = "x-sigil-href"

/** A call that did not reach the server, or whose answer did not decode. */
export class ServerFnError extends Schema.TaggedError<ServerFnError>()(
  "ServerFnError",
  { fn: Schema.String, message: Schema.String },
) {}

/** What a call answers: its value, and the loader results its write changed. */
const answer = <S extends Schema.Top>(success: S) =>
  Schema.Struct({ value: success, state: RouterState })

/** The props `fn.form(send)` spreads on a `<form>`. */
export interface FormProps {
  readonly method: "post"
  readonly action: string
  readonly onSubmit: (event: SubmitEvent) => void
}

/**
 * The props `fn.button(send)` spreads on a submit `<button>`: it posts its
 * form to its own function, so one form holds the buttons of several.
 */
export interface ButtonProps {
  readonly type: "submit"
  readonly formaction: string
  readonly formmethod: "post"
  readonly onClick: (event: MouseEvent) => void
}

/**
 * A server function. Call it like a function: `createNote({ title })` is an
 * Effect that needs `ServerFns` (the server's handlers, or the browser's
 * client), so a machine's task runs it as it runs any Effect.
 */
export interface ServerFn<
  Name extends string,
  Payload extends Schema.Struct<Schema.Struct.Fields>,
  Success extends Schema.Top,
  Error extends Schema.Top,
> {
  (
    input: Payload["Type"],
  ): Effect.Effect<Success["Type"], Error["Type"] | ServerFnError, ServerFns>
  readonly name: Name
  readonly payload: Payload
  readonly success: Success
  readonly error: Error
  /** The Effect RPC the browser calls. */
  readonly rpc: Rpc.Rpc<
    Name,
    Payload,
    ReturnType<typeof answer<Success>>,
    Error
  >
  /**
   * The props of a `<form>` that calls it: `method` and `action` post its
   * fields to the server without JavaScript (decoded with `payload`'s form
   * encoding, then a `303` back to the page); with JavaScript, a submit whose
   * fields decode is not posted but given to `send` (a machine's sender).
   */
  readonly form: (send: (input: Payload["Type"]) => void) => FormProps
  /**
   * The props of a submit `<button>` that calls it with its form's fields
   * (`formaction`): a form with buttons of several functions posts to the one
   * whose button was pressed, and with JavaScript gives that one's decoded
   * fields to its `send`.
   */
  readonly button: (send: (input: Payload["Type"]) => void) => ButtonProps
  /** Its handler, for `serverFns` on the server. */
  readonly implement: <R>(
    handler: (
      input: Payload["Type"],
    ) => Effect.Effect<Success["Type"], Error["Type"], R>,
  ) => Implementation<R>
}

export type AnyServerFn = ServerFn<
  string,
  Schema.Struct<Schema.Struct.Fields>,
  Schema.Top,
  Schema.Top
>

/** A server function with its handler. */
export interface Implementation<R> {
  readonly fn: AnyServerFn
  readonly handler: (input: unknown) => Effect.Effect<unknown, unknown, R>
}

/** How calls run: on the server its handlers, in the browser over HTTP (`ServerFn.layerClient`). */
export class ServerFns extends Context.Service<
  ServerFns,
  {
    readonly call: (
      fn: AnyServerFn,
      input: unknown,
    ) => Effect.Effect<unknown, unknown>
  }
>()("sigil/fn/ServerFns") {}

/**
 * A payload's form encoding: what a `<form>` posts, decoded the same in the
 * browser and on the server. Each field is a string (`Schema.toCodecStringTree`:
 * a number input decodes to a `Schema.Number`, `"true"` to a `Schema.Boolean`),
 * a name posted more than once is an array, and once is an array of one
 * where the field is one. A `Schema.Boolean` field is a checkbox: `"on"` (a
 * checkbox's default value) or `"true"` is `true`, absent or `"false"` is
 * `false`, anything else is refused. An array field
 * nothing posted is empty, and an optional field posted empty is absent.
 */
const formDecoders = new WeakMap<
  Schema.Top,
  (params: UrlParams.UrlParams) => Exit.Exit<unknown, Schema.SchemaError>
>()

const formDecoder = (payload: Schema.Struct<Schema.Struct.Fields>) => {
  const made = formDecoders.get(payload)
  if (made !== undefined) return made
  const decode = Schema.decodeUnknownExit(
    // A payload's Schemas decode without services (a server function's are sent).
    Schema.toCodecArrayFromSingle(
      Schema.toCodecStringTree(payload),
    ) as unknown as Schema.Decoder<unknown>,
  )
  const fields = payload.ast.propertySignatures
  const decoder = (params: UrlParams.UrlParams) => {
    const record: Record<string, unknown> = UrlParams.toRecord(params)
    for (const { name, type } of fields) {
      const key = String(name)
      const value = record[key]
      if (SchemaAST.isBoolean(type)) {
        if (value === undefined) record[key] = "false"
        else if (value === "on") record[key] = "true"
      } else if (value === undefined && SchemaAST.isArrays(type))
        record[key] = []
      else if (value === "" && SchemaAST.isOptional(type)) delete record[key]
    }
    return decode(record) as Exit.Exit<unknown, Schema.SchemaError>
  }
  formDecoders.set(payload, decoder)
  return decoder
}

/** A form's fields decoded with the function's payload (its form encoding, above). */
export const decodeForm = (
  fn: AnyServerFn,
  params: UrlParams.UrlParams,
): Effect.Effect<unknown, Schema.SchemaError> =>
  Effect.suspend(() => formDecoder(fn.payload)(params))

/**
 * The fields of the form `submitter` submits, with its own `name=value` as a
 * post sends them (Enter in a field has no submitter); files are left out.
 */
const submitted = (
  form: HTMLFormElement,
  submitter: HTMLElement | null,
): UrlParams.UrlParams =>
  UrlParams.fromInput(
    [...new FormData(form, submitter)].flatMap(([key, value]) =>
      typeof value === "string" ? [[key, value] as const] : [],
    ),
  )

export const make = <
  const Name extends string,
  const Fields extends Schema.Struct.Fields,
  Success extends Schema.Top = typeof Schema.Void,
  Error extends Schema.Top = typeof Schema.Never,
>(
  name: Name,
  options: {
    readonly payload: Fields
    readonly success?: Success
    readonly error?: Error
  },
): ServerFn<Name, Schema.Struct<Fields>, Success, Error> => {
  const payload = Schema.Struct(options.payload)
  const success = (options.success ?? Schema.Void) as Success
  const error = (options.error ?? Schema.Never) as Error
  const action = `${fnPath}/${name}`
  /** Gives the decoded fields to `send` and cancels the post; fields the Schema refuses are posted: the server answers what is wrong. */
  const submit = (
    event: Event,
    form: HTMLFormElement | null,
    submitter: HTMLElement | null,
    send: (input: Schema.Struct<Fields>["Type"]) => void,
  ) => {
    if (form === null) return
    const decoded = formDecoder(payload)(submitted(form, submitter))
    if (Exit.isFailure(decoded)) return
    event.preventDefault()
    send(decoded.value as Schema.Struct<Fields>["Type"])
  }
  const call = (input: Schema.Struct<Fields>["Type"]) =>
    ServerFns.use((fns) =>
      fns.call(fn as unknown as AnyServerFn, input),
    ) as Effect.Effect<
      Success["Type"],
      Error["Type"] | ServerFnError,
      ServerFns
    >
  const fn = Object.assign(call, {
    payload,
    success,
    error,
    rpc: Rpc.make(name, { payload, success: answer(success), error }),
    form: (
      send: (input: Schema.Struct<Fields>["Type"]) => void,
    ): FormProps => ({
      method: "post",
      action,
      onSubmit: (event) => {
        // The button's own `name=value` counts, as in a post; Enter in a field has none.
        const submitter =
          (event.submitter instanceof HTMLButtonElement ||
            event.submitter instanceof HTMLInputElement) &&
          event.submitter.type === "submit"
            ? event.submitter
            : null
        // A button of another function (`fn.button`) handled its own click.
        if (
          submitter !== null &&
          submitter.hasAttribute("formaction") &&
          submitter.getAttribute("formaction") !== action
        )
          return
        submit(event, event.currentTarget as HTMLFormElement, submitter, send)
      },
    }),
    button: (
      send: (input: Schema.Struct<Fields>["Type"]) => void,
    ): ButtonProps => ({
      type: "submit",
      formaction: action,
      formmethod: "post",
      // Enter in a field clicks the form's first submit button, so this runs for it too.
      onClick: (event) => {
        const button = event.currentTarget as HTMLButtonElement
        submit(event, button.form, button, send)
      },
    }),
    implement: <R>(
      handler: (
        input: Schema.Struct<Fields>["Type"],
      ) => Effect.Effect<Success["Type"], Error["Type"], R>,
    ): Implementation<R> => ({
      fn: fn as unknown as AnyServerFn,
      handler: handler as Implementation<R>["handler"],
    }),
  })
  // `name` is a function's own read-only property: define it.
  Object.defineProperty(fn, "name", { value: name })
  return fn as unknown as ServerFn<Name, Schema.Struct<Fields>, Success, Error>
}

/**
 * The browser's `ServerFns`: each call is an Effect RPC to the server
 * (`POST /_sigil/fn`, JSON). A call made from a page (whose services hold the
 * `Router`) sends the page's URL, so the answer carries the new data of the
 * page's loaders that the write invalidated, applied with `router.apply`
 * before the call returns; elsewhere the invalidated keys reload what reads
 * them. Its page id (`origin()`) goes along, so the live channel's echo of the
 * write is skipped.
 */
const isClientError = Schema.is(RpcClientError.RpcClientError)

export const layerClient: Layer.Layer<
  ServerFns,
  never,
  HttpClient.HttpClient | Reactivity.Reactivity
> = Layer.effect(
  ServerFns,
  Effect.gen(function* () {
    const reactivity = yield* Reactivity.Reactivity
    const http = (yield* HttpClient.HttpClient).pipe(
      HttpClient.mapRequest(HttpClientRequest.setUrl(fnPath)),
    )
    const protocol = yield* RpcClient.makeProtocolHttp(http).pipe(
      Effect.provide(RpcSerialization.layerJson),
    )
    const scope = yield* Effect.scope
    type Send = (
      input: unknown,
    ) => Effect.Effect<
      { readonly value: unknown; readonly state: RouterState },
      unknown
    >
    // One RPC client per function, made on its first call and kept with the Layer.
    const clients = new Map<string, Send>()
    const clientOf = (fn: AnyServerFn): Effect.Effect<Send> => {
      const made = clients.get(fn.name)
      if (made !== undefined) return Effect.succeed(made)
      return RpcClient.make(RpcGroup.make(fn.rpc)).pipe(
        Effect.map((client) => {
          const send = (client as unknown as Record<string, Send>)[fn.name]!
          clients.set(fn.name, send)
          return send
        }),
        Effect.provideService(RpcClient.Protocol, protocol),
        Effect.provideService(Scope.Scope, scope),
      )
    }
    return ServerFns.of({
      call: Effect.fnUntraced(function* (fn, input) {
        const send = yield* clientOf(fn)
        const router = yield* Effect.serviceOption(Router)
        const { value, state } = yield* send(input).pipe(
          RpcClient.withHeaders({
            [originHeader]: origin(),
            ...(Option.isSome(router)
              ? { [hrefHeader]: router.value.location().href }
              : {}),
          }),
          Effect.mapError((error) =>
            isClientError(error)
              ? new ServerFnError({ fn: fn.name, message: error.message })
              : error,
          ),
        )
        if (Option.isSome(router)) yield* router.value.apply(state)
        else yield* reactivity.invalidate(state.keys)
        return value
      }),
    })
  }),
)
