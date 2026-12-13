// Typed composition: a page cannot be an `Avatar`, which fits only inside an `AvatarGroup` (TS2345).
import { Route } from "sigil/router"
import { Avatar, homeRoute } from "./notes.ts"

export const page = Route.page(homeRoute, () => Avatar({ name: "Ada" }))
