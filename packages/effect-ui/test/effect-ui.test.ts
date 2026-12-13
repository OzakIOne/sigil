import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Component, Mount, UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Dialog, Tabs } from "@sigil/kit"
import { h as sh } from "sigil/dom"
import type { KeyPress } from "sigil/render"
import { onCleanup } from "sigil/signal"
import { Island, Machine } from "../src/index.ts"

const TabsBinding = Machine.make(Tabs.machine)

const values = ["one", "two", "three"]
const tabsSetup = Tabs.setup({ values })
/** What a binding's `onKey` received through `spread`, from the probe below the tabs. */
const probed: Array<KeyPress> = []
const TabsMessage = UiSchema.TaggedEnum({
  ChangedTabs: { state: Tabs.TabsState },
  SentTabs: { events: Schema.Array(Tabs.TabsEvent) },
})

const TabsPanel = Html.component({
  name: "TabsPanel",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({ tabs: Tabs.TabsState }),
  message: TabsMessage,
})
  .make({
    init: () => ({ tabs: Tabs.TabsState.Ready(tabsSetup.input) }),
    update: {
      ChangedTabs: ($, { state }) => $.evolve({ tabs: state }),
      SentTabs: ($, { events }) => $.run(TabsBinding.send(events)),
    },
    subscriptions: () => [
      TabsBinding.changes((state) => TabsMessage.ChangedTabs({ state })),
    ],
    view: (h, model) => {
      const { handle, spread } = TabsBinding.view({
        state: model.tabs,
        id: h.props.id,
        sent: (events) => TabsMessage.SentTabs({ events }),
      })
      const api = Tabs.connect(handle, tabsSetup)
      return h.div.children(
        spread(h.div.attr("aria-label", "probe"), {
          tabStop: true,
          onKey: (key) => {
            probed.push(key)
            return false
          },
        }),
        spread(h.div, api.list()).children(
          values.map((value) =>
            spread(h.button.key(value), api.trigger(value)()).children(value),
          ),
        ),
        values.map((value) =>
          spread(h.div.key(`panel-${value}`), api.content(value)()).children(
            `Panel ${value}`,
          ),
        ),
      )
    },
  })
  .pipe(
    Component.provide((props: { readonly id: string }) =>
      TabsBinding.layer(tabsSetup, props.id),
    ),
  )

const tab = (name: string) => HtmlLocator.role("tab", { name })

layer(TestHost.layer(), { buildPerTest: true })("machine binding", (it) => {
  it.effect("tabs change on click and arrow keys", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TabsPanel, { id: "tabs" })
      yield* play.expect(tab("one")).toHaveAttribute("aria-selected", "true")
      yield* play.click(tab("two"))
      yield* play.expect(tab("two")).toHaveAttribute("aria-selected", "true")
      yield* play.expect(tab("one")).toHaveAttribute("tabindex", "-1")
      yield* play.expect(HtmlLocator.role("tabpanel")).toHaveText("Panel two")
      yield* play.keydown(tab("two"), "ArrowRight")
      yield* play.expect(tab("three")).toHaveAttribute("aria-selected", "true")
      yield* play.keydown(tab("three"), "ArrowRight")
      yield* play.expect(tab("one")).toHaveAttribute("aria-selected", "true")
      yield* play.keydown(tab("one"), "End")
      yield* play.expect(tab("three")).toHaveAttribute("aria-selected", "true")
    }),
  )

  it.effect(
    "a binding's onKey gets effect/ui's key payload as a KeyPress",
    () =>
      Effect.gen(function* () {
        probed.length = 0
        const play = yield* HtmlPlay.make(TabsPanel, { id: "probe" })
        yield* play.keydown(HtmlLocator.label("probe"), "Tab", {
          shift: true,
          ctrl: false,
        })
        // onKey sends nothing, so the keydown is no message.
        yield* play.expectIgnored()
        assert.deepStrictEqual(probed, [
          { key: "Tab", shift: true, ctrl: false },
        ])
      }),
  )
})

const IslandMessage = UiSchema.TaggedEnum({
  ClickedIsland: { count: Schema.Number },
  ClickedStepFive: {},
  ClickedHide: {},
})
const disposed: Array<string> = []
const Counter = Island.make(
  "Counter",
  { step: Schema.Number },
  (args, emit: (count: number) => void) => {
    let count = 0
    onCleanup(() => disposed.push("counter"))
    return sh.button(
      {
        onClick: () => {
          count += args().step
          emit(count)
        },
      },
      () => `step ${args().step}`,
    )
  },
)

const Host = Html.component({
  name: "Host",
  model: Schema.Struct({
    clicks: Schema.Number,
    step: Schema.Number,
    show: Schema.Boolean,
  }),
  message: IslandMessage,
}).make({
  init: () => ({ clicks: 0, step: 1, show: true }),
  update: {
    ClickedIsland: ($, { count }) => $.evolve({ clicks: count }),
    ClickedStepFive: ($) => $.evolve({ step: 5 }),
    ClickedHide: ($) => $.evolve({ show: false }),
  },
  view: (h, model) =>
    h.div.children(
      h.p.class("clicks").children(`clicks ${model.clicks}`),
      h.button
        .class("step-five")
        .on("click", IslandMessage.ClickedStepFive())
        .children("step 5"),
      h.button
        .class("hide")
        .on("click", IslandMessage.ClickedHide())
        .children("hide"),
      model.show &&
        h.div
          .class("island")
          .onMount(
            Counter({ step: model.step }).pipe(
              Mount.map((count) => IslandMessage.ClickedIsland({ count })),
            ),
          ),
    ),
})

describe("island binding", () => {
  it.live(
    "renders, takes new args, reports back and is disposed on unmount",
    () =>
      Effect.gen(function* () {
        const container = document.createElement("div")
        document.body.append(container)
        yield* BrowserHost.mountEffect(Host, {}, container)
        const click = (selector: string) =>
          (container.querySelector(selector) as HTMLButtonElement).click()
        yield* Effect.sleep("10 millis")
        const button = container.querySelector(".island button")
        assert.strictEqual(button?.textContent, "step 1")

        click(".step-five")
        yield* Effect.sleep("10 millis")
        assert.strictEqual(button?.textContent, "step 5")
        assert.strictEqual(container.querySelector(".island button"), button)

        ;(button as HTMLButtonElement).click()
        yield* Effect.sleep("10 millis")
        assert.strictEqual(
          container.querySelector(".clicks")?.textContent,
          "clicks 5",
        )

        ;(button as HTMLButtonElement).click()
        yield* Effect.sleep("10 millis")
        assert.strictEqual(
          container.querySelector(".clicks")?.textContent,
          "clicks 10",
        )

        click(".hide")
        yield* Effect.sleep("10 millis")
        assert.isNull(container.querySelector(".island"))
        assert.deepStrictEqual(disposed, ["counter"])
      }).pipe(Effect.scoped),
  )
})

const DialogBinding = Machine.make(Dialog.machine)
/** Each change of open, as a parent hears it: by watching the state the Model holds. */
const openChanges: Array<boolean> = []
let lastOpen = false
const dialogSetup = Dialog.setup({})

const DialogMessage = UiSchema.TaggedEnum({
  ChangedDialog: { state: Dialog.DialogState },
  SentDialog: { events: Schema.Array(Dialog.DialogEvent) },
})

const ConfirmDialog = Html.component({
  name: "ConfirmDialog",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({ dialog: Dialog.DialogState }),
  message: DialogMessage,
})
  .make({
    init: () => ({ dialog: Dialog.DialogState.Closed }),
    update: {
      ChangedDialog: ($, { state }) => $.evolve({ dialog: state }),
      SentDialog: ($, { events }) => $.run(DialogBinding.send(events)),
    },
    subscriptions: () => [
      DialogBinding.changes((state) => DialogMessage.ChangedDialog({ state })),
    ],
    view: (h, model) => {
      const { handle, spread } = DialogBinding.view({
        state: model.dialog,
        id: h.props.id,
        sent: (events) => DialogMessage.SentDialog({ events }),
      })
      const dialog = Dialog.connect(handle, dialogSetup)
      if (dialog.open() !== lastOpen)
        openChanges.push((lastOpen = dialog.open()))
      return h.div.children(
        spread(h.button, dialog.trigger()).children("Open"),
        spread(h.div, dialog.content()).children(
          spread(h.h2, dialog.title()).children("Title"),
          spread(h.button, dialog.closeTrigger()).children("Cancel"),
        ),
      )
    },
  })
  .pipe(
    Component.provide((props: { readonly id: string }) =>
      DialogBinding.layer(dialogSetup, props.id),
    ),
  )

const DialogHostMessage = UiSchema.TaggedEnum({ ClickedHide: {} })

const DialogHost = Html.component({
  name: "DialogHost",
  model: Schema.Struct({ show: Schema.Boolean }),
  message: DialogHostMessage,
}).make({
  init: () => ({ show: true }),
  update: { ClickedHide: ($) => $.evolve({ show: false }) },
  view: (h, model) =>
    h.div.children(
      h.button
        .class("hide")
        .on("click", DialogHostMessage.ClickedHide())
        .children("hide"),
      model.show && ConfirmDialog(h, { props: { id: "confirm" } }),
    ),
})

describe("machine binding with real DOM", () => {
  it.live(
    "the machine's own effects close the dialog and it stops on unmount",
    () =>
      Effect.gen(function* () {
        const container = document.createElement("div")
        document.body.append(container)
        yield* BrowserHost.mountEffect(DialogHost, {}, container)
        yield* Effect.sleep("10 millis")
        const trigger = document.getElementById(
          "confirm:trigger",
        ) as HTMLButtonElement
        const content = document.getElementById(
          "confirm:content",
        ) as HTMLElement
        assert.isTrue(content.hidden)

        trigger.click()
        yield* Effect.sleep("10 millis")
        assert.isFalse(content.hidden)
        assert.strictEqual(trigger.getAttribute("aria-expanded"), "true")
        assert.deepStrictEqual(openChanges, [true])
        assert.isTrue(content.contains(document.activeElement))

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
        yield* Effect.sleep("10 millis")
        assert.isTrue(content.hidden)
        assert.deepStrictEqual(openChanges, [true, false])
        assert.strictEqual(document.activeElement, trigger)

        trigger.click()
        yield* Effect.sleep("10 millis")
        assert.deepStrictEqual(openChanges, [true, false, true])
        ;(container.querySelector(".hide") as HTMLButtonElement).click()
        yield* Effect.sleep("10 millis")
        assert.isNull(document.getElementById("confirm:content"))
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
        yield* Effect.sleep("10 millis")
        assert.deepStrictEqual(openChanges, [true, false, true])
      }).pipe(Effect.scoped),
  )
})
