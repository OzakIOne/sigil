// JSX takes only service-free components: a child that reads a service is a type error (rule 6, ServiceFreeChild).
import { Effect } from "effect"
import { h } from "sigil/dom"
import { Notes } from "./notes.ts"

const Title = () =>
  Notes.use((notes) => Effect.map(notes.title(1), (title) => h.h1(title)))

export const Page = () => (
  <main>
    <Title />
  </main>
)
