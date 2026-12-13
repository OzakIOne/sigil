import { Router, RouterView } from "sigil/router"
import { Scene } from "sigil/test"
import { Api } from "../src/Api.ts"
import { Auth } from "../src/Auth.ts"
import { pages } from "../src/pages.tsx"
import { rootRoute } from "../src/routes.tsx"

/** The kitchen sink as main.tsx wires it, with the test Api, in memory at `url`. */
export const app = (url: string) =>
  Scene.make(RouterView(), {
    url,
    layers: [
      Api.layerTest,
      Auth.layer,
      Router.layer({ root: rootRoute, pages }),
    ],
  })
