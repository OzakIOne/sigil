import { make } from "./scene.ts"
import { renderPage } from "./server.ts"

export {
  type Expectation,
  type Options,
  type Provided,
  type Scene as SceneShape,
  SceneError,
  type Step,
  type StepOptions,
  type StepResult,
} from "./scene.ts"
export { type ServerOptions } from "./server.ts"
export {
  label,
  type Locator,
  role,
  type RoleOptions,
  text,
  type TextMatch,
} from "./locator.ts"

/**
 * Tests that drive the app as a user does, at unit speed: `const scene =
 * yield* Scene.make(RouterView(), { url, layers })`, then steps
 * (`scene.click(role("button", { name: "Save" }))`) and assertions
 * (`scene.expect(text("Saved")).toBeVisible`), each settled first.
 * `Scene.renderPage(href, { root, pages }, { layers })` renders a page as
 * the server would, under the same `TestClock`.
 */
export const Scene = { make, renderPage }
export { check, type CheckOptions } from "./check.ts"
