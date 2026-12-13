/** @jsxImportSource react */
/**
 * The kit's machines drawn with React Native components (react-native-web in
 * happy-dom): `normalizeNativeProps` turns each binding into `role`, `aria-*`,
 * `id` and `onPress`, and the actors run with the browser's host effects.
 */
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { StrictMode, act, useState } from "react"
import { type Root, createRoot } from "react-dom/client"
import { Pressable, Text, View } from "react-native-web"
import { afterEach, expect } from "vitest"
import { Dialog, Tabs } from "@sigil/kit"
import { normalizeNativeProps, useMachine } from "@sigil/react"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const roots: Array<Root> = []
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  document.body.innerHTML = ""
})

const values = ["one", "two"] as const

const App = () => {
  const [dialogSetup] = useState(() => Dialog.setup({}))
  const dialog = Dialog.connect(
    useMachine(Dialog.machine, { ...dialogSetup, id: "d" }),
    dialogSetup,
  )
  const [tabsSetup] = useState(() => Tabs.setup({ values, label: "Views" }))
  const tabs = Tabs.connect(
    useMachine(Tabs.machine, { ...tabsSetup, id: "t" }),
    tabsSetup,
  )
  return (
    <View>
      <Pressable {...normalizeNativeProps(dialog.trigger())}>
        <Text>Open</Text>
      </Pressable>
      <View {...normalizeNativeProps(dialog.content())}>
        <Text {...normalizeNativeProps(dialog.title())}>Title</Text>
        <Pressable {...normalizeNativeProps(dialog.closeTrigger())}>
          <Text>x</Text>
        </Pressable>
      </View>
      <View {...normalizeNativeProps(tabs.list())}>
        {values.map((value) => (
          <Pressable
            key={value}
            {...normalizeNativeProps(tabs.trigger(value)())}
          >
            <Text>{value}</Text>
          </Pressable>
        ))}
      </View>
      {values.map((value) => (
        <View key={value} {...normalizeNativeProps(tabs.content(value)())}>
          <Text>{`panel ${value}`}</Text>
        </View>
      ))}
    </View>
  )
}

const mount = () => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
}

const byId = (id: string) => document.getElementById(id)!
const displayed = (id: string) => getComputedStyle(byId(id)).display !== "none"

it.live(
  "react-native-web draws the bindings with roles, states and onPress",
  () =>
    Effect.gen(function* () {
      mount()
      const trigger = byId("d:trigger")
      expect(trigger.getAttribute("role")).toBe("button")
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
      expect(displayed("d:content")).toBe(false)

      act(() => trigger.click())
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      expect(displayed("d:content")).toBe(true)
      const content = byId("d:content")
      expect(content.getAttribute("role")).toBe("dialog")
      expect(content.getAttribute("aria-modal")).toBe("true")
      expect(content.getAttribute("aria-labelledby")).toBe("d:title")
      // The browser host effects moved focus in.
      yield* Effect.sleep(50)
      expect(document.activeElement).toBe(byId("d:closeTrigger"))
      expect(byId("d:closeTrigger").getAttribute("aria-label")).toBe("Close")

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      })
      yield* Effect.sleep(20)
      expect(displayed("d:content")).toBe(false)
      expect(document.activeElement).toBe(trigger)

      const list = document.querySelector("[role=tablist]")!
      expect(list.getAttribute("aria-label")).toBe("Views")
      expect(byId("t:trigger-one").getAttribute("aria-selected")).toBe("true")
      act(() => byId("t:trigger-two").click())
      expect(byId("t:trigger-two").getAttribute("aria-selected")).toBe("true")
      expect(byId("t:trigger-one").getAttribute("aria-selected")).toBe("false")
      expect(displayed("t:content-two")).toBe(true)
      expect(displayed("t:content-one")).toBe(false)
    }),
)
