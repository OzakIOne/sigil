// A message uses `{name}` and the call gives no values: `t` requires them (TS2554), so no text prints a bare placeholder.
import { I18n } from "sigil/i18n"

const messages = I18n.make({
  name: "forbidden/Greeting",
  fallback: "en",
  catalogs: { en: { hello: "Hello {name}" }, fr: { hello: "Bonjour {name}" } },
})

export const text = messages.translator("fr").t("hello")
