import { BrowserRuntime } from "@effect/platform-browser"
import { Layer, Schema } from "effect"
import { render } from "sigil/dom"
import "./app.css"
import { BoardView, mintId } from "./BoardView.tsx"
import { Member } from "./types.ts"
import { layerBoard } from "./wire.ts"

const ADJECTIVES = [
  "quick",
  "quiet",
  "bright",
  "brave",
  "calm",
  "keen",
  "warm",
  "wry",
]
const ANIMALS = [
  "otter",
  "heron",
  "lynx",
  "finch",
  "badger",
  "gecko",
  "tapir",
  "wren",
]

/**
 * Who this tab is: flags, decoded once where the app starts. Identity is per
 * tab (sessionStorage), so two tabs of one browser are two people.
 */
const me = (): Member => {
  const stored = Schema.decodeOption(Schema.fromJsonString(Member))(
    sessionStorage.getItem("board:me") ?? "",
  )
  if (stored._tag === "Some") return stored.value
  const id = mintId()
  const pick = (list: ReadonlyArray<string>, at: number) =>
    list[parseInt(id[at]!, 16) % list.length]!
  const member = { id, name: `${pick(ADJECTIVES, 0)}-${pick(ANIMALS, 1)}` }
  sessionStorage.setItem("board:me", JSON.stringify(member))
  return member
}

const member = me()

Layer.launch(
  Layer.effectDiscard(
    render(BoardView({ me: member }), document.getElementById("app")!),
  ).pipe(Layer.provide(layerBoard(member))),
).pipe(BrowserRuntime.runMain)
