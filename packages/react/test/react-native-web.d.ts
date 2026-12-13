// react-native-web ships no types; the style tests declare `View` and `Text`, these tests add `Pressable`.
declare module "react-native-web" {
  import type { ComponentType, ReactNode } from "react"
  export const Pressable: ComponentType<{
    readonly onPress?: () => void
    readonly style?: object
    readonly testID?: string
    readonly children?: ReactNode
  }>
}
