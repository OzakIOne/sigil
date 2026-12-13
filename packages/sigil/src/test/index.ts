import { make } from "./scene.ts"

export {
  type Expectation,
  type Options,
  type Provided,
  type Scene as SceneShape,
  SceneError,
  type StepOptions,
} from "./scene.ts"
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
 * (`scene.expect(text("Saved")).toBeVisible()`), each settled first.
 */
export const Scene = { make }
export { check, type CheckOptions } from "./check.ts"
