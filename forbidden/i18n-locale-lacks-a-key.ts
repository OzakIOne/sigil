// A locale lacks a key the others have: `I18n.make` refuses its catalog (TS2322), so a missing translation is not a runtime fallback.
import { I18n } from "sigil/i18n"

export const messages = I18n.make({
  name: "forbidden/Messages",
  fallback: "en",
  catalogs: {
    en: { title: "Lessons", empty: "No lessons yet" },
    fr: { title: "Leçons" },
  },
})
