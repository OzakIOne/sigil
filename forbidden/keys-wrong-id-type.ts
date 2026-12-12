// A reactivity key whose id has the wrong type (Route.keys).
import { key } from "./notes.ts"

export const noteKey = key("note", "3")
