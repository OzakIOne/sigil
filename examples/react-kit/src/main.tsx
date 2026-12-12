/** @jsxImportSource react */
import { Context } from "effect"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { SigilProvider } from "@sigil/react"
import { App } from "./App.tsx"

createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <SigilProvider services={Context.empty()}>
      <App />
    </SigilProvider>
  </StrictMode>,
)
