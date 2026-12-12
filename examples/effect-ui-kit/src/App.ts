import { css } from "@sigil/design"
import { Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import { Dialog, Tabs } from "@sigil/kit"
import { Island, MachineBinding } from "@sigil/effect-ui"
import { Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { component, For, h as sigil } from "sigil/dom"
import { useMachine } from "sigil/machine"

const sections = ["Profile", "Billing", "Danger"]
const TabsMachine = MachineBinding.make(Tabs.machine, "tabs")
const DialogMachine = MachineBinding.make(Dialog.machine, "dialog")
const tabsSetup = Tabs.setup({ values: sections })
const dialogSetup = Dialog.setup({})

const styles = {
  page: css.class({
    maxWidth: "prose",
    marginInline: "auto",
    paddingInline: "lg",
    paddingBlock: "xl",
  }),
  tabList: css.class({
    display: "flex",
    gap: "xs",
    borderBottomWidth: "hairline",
    borderBottomStyle: "solid",
    borderBottomColor: "line",
  }),
  tab: css.class({
    background: "transparent",
    color: "muted",
    borderWidth: "none",
    borderBottomWidth: "thick",
    borderBottomStyle: "solid",
    borderBottomColor: "transparent",
    paddingBlock: "sm",
    paddingInline: "md",
    cursor: "pointer",
    "&[aria-selected=true]": {
      color: "text",
      fontWeight: "strong",
      borderBottomColor: "accent",
    },
  }),
  button: css.class({
    backgroundColor: "control",
    color: "text",
    borderWidth: "hairline",
    borderStyle: "solid",
    borderColor: "line",
    borderRadius: "md",
    paddingBlock: "xs",
    paddingInline: "md",
    marginInline: "xs",
    cursor: "pointer",
    _hover: { borderColor: "edge" },
    "&[aria-pressed=true]": { borderColor: "accent" },
  }),
  backdrop: css.class({ position: "fixed", inset: 0, background: "scrim" }),
  content: css.class({
    position: "fixed",
    top: "third",
    left: "half",
    translate: "centerX",
    backgroundColor: "panel",
    paddingBlock: "lg",
    paddingInline: "xl",
    borderRadius: "lg",
    boxShadow: "overlay",
  }),
  island: `island ${css.class({
    borderWidth: "hairline",
    borderStyle: "dashed",
    borderColor: "edge",
    borderRadius: "md",
    paddingBlock: "sm",
    paddingInline: "lg",
  })}`,
}

const SettingsTabsMessage = UiSchema.TaggedEnum({
  ChangedTabs: { state: Tabs.TabsState },
  SentTabs: { events: Schema.Array(Tabs.TabsEvent) },
})

export const SettingsTabs = Html.component({
  name: "SettingsTabs",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({ tabs: Tabs.TabsState }),
  message: SettingsTabsMessage,
})
  .make({
    init: () => ({ tabs: Tabs.TabsState.Ready(tabsSetup.input) }),
    update: {
      ChangedTabs: ($, { state }) => $.evolve({ tabs: state }),
      SentTabs: ($, { events }) => $.run(TabsMachine.send(events)),
    },
    subscriptions: () => [
      TabsMachine.changes((state) =>
        SettingsTabsMessage.ChangedTabs({ state }),
      ),
    ],
    view: (h, model) => {
      const { handle, spread } = TabsMachine.view({
        state: model.tabs,
        id: h.props.id,
        sent: (events) => SettingsTabsMessage.SentTabs({ events }),
      })
      const tabs = Tabs.connect(handle)
      return spread(h.section, tabs.root()).children(
        spread(h.div.class(styles.tabList), tabs.list()).children(
          sections.map((section) =>
            spread(
              h.button.key(section).class(styles.tab),
              tabs.trigger(section)(),
            ).children(section),
          ),
        ),
        sections.map((section) =>
          spread(
            h.div.key(`panel-${section}`),
            tabs.content(section)(),
          ).children(
            h.p(
              `${section} settings, rendered by effect/ui, selected by a kit machine.`,
            ),
          ),
        ),
      )
    },
  })
  .pipe(
    Component.provide((props: { readonly id: string }) =>
      TabsMachine.layer(tabsSetup, props.id),
    ),
  )

const DeleteDialogMessage = UiSchema.TaggedEnum({
  ChangedDialog: { state: Dialog.DialogState },
  SentDialog: { events: Schema.Array(Dialog.DialogEvent) },
  ClickedDelete: {},
})

export const DeleteDialog = Html.component({
  name: "DeleteDialog",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({
    dialog: Dialog.DialogState,
    deleted: Schema.Boolean,
  }),
  message: DeleteDialogMessage,
})
  .make({
    init: () => ({ dialog: Dialog.DialogState.Closed, deleted: false }),
    update: {
      ChangedDialog: ($, { state }) => $.evolve({ dialog: state }),
      SentDialog: ($, { events }) => $.run(DialogMachine.send(events)),
      ClickedDelete: ($) =>
        $.evolve({ deleted: true }).run(
          DialogMachine.send([Dialog.DialogEvent.Close]),
        ),
    },
    subscriptions: () => [
      DialogMachine.changes((state) =>
        DeleteDialogMessage.ChangedDialog({ state }),
      ),
    ],
    view: (h, model) => {
      const { handle, spread } = DialogMachine.view({
        state: model.dialog,
        id: h.props.id,
        sent: (events) => DeleteDialogMessage.SentDialog({ events }),
      })
      const dialog = Dialog.connect(handle, dialogSetup)
      return h.section.children(
        spread(h.button.class(styles.button), dialog.trigger()).children(
          "Delete account…",
        ),
        model.deleted &&
          h.p.attr("role", "status").children("Account deleted."),
        spread(h.div.class(styles.backdrop), dialog.backdrop()),
        spread(h.div.class(styles.content), dialog.content()).children(
          spread(h.h2, dialog.title()).children("Delete the account?"),
          spread(h.p, dialog.description()).children(
            "Escape, a click outside or Cancel close it.",
          ),
          h.button
            .class(styles.button)
            .on("click", DeleteDialogMessage.ClickedDelete())
            .children("Delete"),
          spread(h.button.class(styles.button), dialog.closeTrigger()).children(
            "Cancel",
          ),
        ),
      )
    },
  })
  .pipe(
    Component.provide((props: { readonly id: string }) =>
      DialogMachine.layer(dialogSetup, props.id),
    ),
  )

const TallyState = State({
  Counting: {
    items: Schema.Array(Schema.Struct({ id: Schema.Number, n: Schema.Number })),
  },
})
const TallyEvent = Event({ Add: { n: Schema.Number } })
const tally = Machine.make({
  state: TallyState,
  event: TallyEvent,
  initial: TallyState.Counting({ items: [] }),
}).on(TallyState.Counting, TallyEvent.Add, ({ state, event }) =>
  TallyState.Counting({
    items: [...state.items, { id: state.items.length, n: event.n }],
  }),
)

/**
 * A sigil island: a fine-grained list. Adding an item inserts one row; the total is one text node
 * that updates in place. effect/ui owns `step` and hears the total through `emit`; the list is the
 * island's own machine.
 */
const Tally = Island.make(
  "Tally",
  { step: Schema.Number },
  (args, emit: (total: number) => void) =>
    component(() =>
      Effect.gen(function* () {
        const list = yield* useMachine(tally, { name: "tally" })
        const items = list.project((s) => s.items)
        const total = list.select((s) =>
          s.items.reduce((sum, item) => sum + item.n, 0),
        )
        return sigil.div(
          { class: styles.island },
          sigil.button(
            {
              class: styles.button,
              onClick: () => {
                list.send(TallyEvent.Add({ n: args().step }))
                emit(total())
              },
            },
            () => `Add ${args().step}`,
          ),
          sigil.output(() => `total ${total()}`),
          sigil.ul(
            For({
              each: items,
              key: (item) => item.id,
              children: (item) => sigil.li(String(item.n)),
            }),
          ),
        )
      }),
    )(),
)

const AppMessage = UiSchema.TaggedEnum({
  ClickedStep: { step: Schema.Number },
  ClickedToggleIsland: {},
  ReportedTotal: { total: Schema.Number },
})

export const App = Html.component({
  name: "App",
  model: Schema.Struct({
    step: Schema.Number,
    island: Schema.Boolean,
    total: Schema.Number,
  }),
  message: AppMessage,
}).make({
  init: () => ({ step: 1, island: true, total: 0 }),
  update: {
    ClickedStep: ($, { step }) => $.evolve({ step }),
    ClickedToggleIsland: ($) => $.evolve({ island: (island) => !island }),
    ReportedTotal: ($, { total }) => $.evolve({ total }),
  },
  view: (h, model) =>
    h.main.class(styles.page).children(
      h.h1("sigil machines and islands in effect/ui"),
      h.h2("Tabs (kit machine, effect/ui markup)"),
      SettingsTabs(h, { props: { id: "settings" } }),
      h.h2("Dialog (kit machine, effect/ui markup)"),
      DeleteDialog(h, { props: { id: "delete" } }),
      h.h2("sigil island"),
      h.p.children(
        "Step: ",
        [1, 5, 10].map((step) =>
          h.button
            .key(`step-${step}`)
            .class(styles.button)
            .attr("aria-pressed", `${model.step === step}`)
            .on("click", AppMessage.ClickedStep({ step }))
            .children(String(step)),
        ),
        h.button
          .class(styles.button)
          .on("click", AppMessage.ClickedToggleIsland())
          .children(model.island ? "Unmount island" : "Mount island"),
      ),
      h.p
        .attr("role", "status")
        .children(`effect/ui heard total ${model.total}`),
      model.island &&
        h.div.onMount(
          Tally({ step: model.step }).pipe(
            Mount.map((total) => AppMessage.ReportedTotal({ total })),
          ),
        ),
    ),
})
