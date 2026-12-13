// Not a proof: the routes and service the proofs share. It compiles.
import { Context, Effect, Schema } from "effect"
import { Route } from "sigil/router"

export class Notes extends Context.Service<
  Notes,
  { readonly title: (id: number) => Effect.Effect<string> }
>()("forbidden/Notes") {}

export const rootRoute = Route.root()

export const homeRoute = Route.make(rootRoute, { path: "/" })

export const noteRoute = Route.make(rootRoute, {
  path: "notes/:id",
  params: { id: Schema.NumberFromString },
  search: {
    tab: Schema.String.pipe(
      Schema.withDecodingDefaultKey(Effect.succeed("info")),
    ),
  },
  loader: ({ params }) => Effect.succeed({ title: `Note ${params.id}` }),
})

export const key = Route.keys<{ notes: void; note: number }>()

// A compound component: an `Avatar` fits only inside an `AvatarGroup`.
import { component, h, type Members, members } from "sigil/dom"

export const Avatar = component(
  { tag: "Avatar", inside: "AvatarGroup" },
  (props: { readonly name: string }) => h.span(props.name),
)

export const AvatarGroup = component(
  { tag: "AvatarGroup" },
  (props: { readonly children: Members<"AvatarGroup"> }) =>
    h.div(members("AvatarGroup", props.children)),
)

// Context: a `SizedGroup` provides `AvatarSize` to its members; a
// `SizedAvatar` reads it, so it fits only in a parent that provides it.
export class AvatarSize extends Context.Service<
  AvatarSize,
  { readonly px: number }
>()("forbidden/AvatarSize") {}

export const SizedAvatar = component(
  { tag: "Avatar", inside: "AvatarGroup" },
  (props: { readonly name: string }) =>
    Effect.gen(function* () {
      const size = yield* AvatarSize
      return h.span({ "data-px": String(size.px) }, props.name)
    }),
)

export const SizedGroup = component(
  { tag: "AvatarGroup" },
  (props: {
    readonly px: number
    readonly children: Members<"AvatarGroup", string, never, AvatarSize>
  }) =>
    h.div(
      members(
        "AvatarGroup",
        props.children,
        Context.make(AvatarSize, { px: props.px }),
      ),
    ),
)

/** Lets its members need `AvatarSize` but does not provide it. */
export const ForgetfulGroup = component(
  { tag: "AvatarGroup" },
  (props: {
    readonly children: Members<"AvatarGroup", string, never, AvatarSize>
  }) => h.div(members("AvatarGroup", props.children)),
)

// A port: `Said` comes in, `Say` goes out.
import { Port } from "sigil/port"

export const chat = Port.make({
  name: "chat",
  incoming: Schema.TaggedStruct("Said", { text: Schema.String }),
  outgoing: Schema.TaggedStruct("Say", { text: Schema.String }),
})
